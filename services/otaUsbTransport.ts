import { OtaEvent, OtaInfo, OtaStatus, OtaTransport, otaSleep, parseInfo, parseStatus, withTimeout } from './otaProtocol';

export const USB_ID = { vendorId: 0x303a, productId: 0x4020 } as const;
interface UsbEndpoint { endpointNumber: number; direction: string; type: string; packetSize: number }
export interface OtaUsbDevice {
  vendorId: number; productId: number; productName?: string; serialNumber?: string; opened: boolean;
  configuration?: { configurationValue: number; interfaces: { interfaceNumber: number; alternate: { interfaceClass: number; endpoints: UsbEndpoint[] } }[] };
  open(): Promise<void>; close(): Promise<void>; selectConfiguration(value: number): Promise<void>; claimInterface(value: number): Promise<void>;
  transferOut(endpoint: number, bytes: Uint8Array): Promise<{ status: string; bytesWritten: number }>;
  transferIn(endpoint: number, length: number): Promise<{ status: string; data?: DataView }>;
  controlTransferOut(setup: { requestType: string; recipient: string; request: number; value: number; index: number }): Promise<unknown>;
}
export interface OtaUsb extends EventTarget {
  requestDevice(options: { filters: typeof USB_ID[] }): Promise<OtaUsbDevice>;
  getDevices(): Promise<OtaUsbDevice[]>;
}
export const getWebUsb = () => (navigator as Navigator & { usb?: OtaUsb }).usb;
export function usbRequest(op: number, id: number, payload = new Uint8Array()) {
  if (!Number.isInteger(id) || id < 1 || id > 0xffffffff || !Number.isInteger(op) || op < 1 || op > 5 || payload.length > 512)
    throw new Error('Invalid USB request');
  const bytes = new Uint8Array(12 + payload.length); bytes.set([78, 88, 1, op]);
  const view = new DataView(bytes.buffer); view.setUint16(4, payload.length, true); view.setUint32(8, id, true); bytes.set(payload, 12);
  return bytes;
}
export class OtaUsbTransport implements OtaTransport {
  readonly kind = 'usb' as const;
  readonly source = 2;
  disconnected = true;
  private device?: OtaUsbDevice;
  private peer?: number;
  private nextId = 0;
  private generation = 0;
  private rpcBusy = false;
  private pendingReject?: (error: Error) => void;
  private retiring?: Promise<void>;
  private disconnectListener = (event: Event) => {
    if ((event as Event & { device: OtaUsbDevice }).device !== this.device) return;
    this.invalidate(new Error('USB removed. Reconnect and restart from the beginning.'));
    this.event('disconnected', { transport: 'usb', reason: 'device-removed' });
  };
  constructor(private usb: OtaUsb, private event: OtaEvent = () => {}, private timeout = 10000) {}
  private invalidate(error: Error) { this.disconnected = true; this.pendingReject?.(error); }
  private bounded<T>(name: string, work: (live: () => void) => Promise<T>, timeout = this.timeout): Promise<T> {
    if (this.disconnected) return Promise.reject(new Error('USB session retired. Reconnect before retrying.'));
    const generation = this.generation;
    const live = () => { if (this.disconnected || generation !== this.generation) throw new Error('USB session retired.'); };
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error, result?: T) => {
        if (settled) return; settled = true; clearTimeout(timer);
        if (this.pendingReject === fail) this.pendingReject = undefined;
        if (error) reject(error); else resolve(result!);
      };
      const fail = (error: Error) => finish(error);
      const timer = setTimeout(() => {
        this.event('usb-timeout', { operation: name });
        this.invalidate(new Error(`USB ${name} timed out. Reconnect and restart from the beginning.`));
        void this.retire();
      }, timeout);
      this.pendingReject = fail;
      Promise.resolve().then(() => { if (!settled) { live(); return work(live); } }).then(result => finish(undefined, result), fail);
    });
  }
  async rpc(op: number, payload = new Uint8Array(), timeout = this.timeout): Promise<Uint8Array> {
    if (this.rpcBusy) throw new Error('A USB request is already pending.');
    this.rpcBusy = true;
    const id = this.nextId = this.nextId % 0xffffffff + 1, device = this.device!;
    try {
      return await this.bounded(`request ${op}`, async live => {
        const bytes = usbRequest(op, id, payload);
        const sent = await device.transferOut(1, bytes); live();
        if (sent.status !== 'ok' || sent.bytesWritten !== bytes.length) throw new Error('Incomplete USB write.');
        let reply = new Uint8Array();
        while (reply.length < 12 || reply.length < 12 + new DataView(reply.buffer).getUint16(4, true)) {
          const received = await device.transferIn(1, 1024); live();
          if (received.status !== 'ok' || !received.data?.byteLength) throw new Error('Incomplete USB reply.');
          const part = new Uint8Array(received.data.buffer, received.data.byteOffset, received.data.byteLength);
          if (reply.length + part.length > 524) throw new Error('Oversized USB response.');
          const joined = new Uint8Array(reply.length + part.length); joined.set(reply); joined.set(part, reply.length); reply = joined;
          if (reply.length >= 12) {
            const view = new DataView(reply.buffer);
            if (reply[0] !== 78 || reply[1] !== 88 || reply[2] !== 1 || reply[3] !== (op | 0x80) || reply[7] !== 0 ||
                view.getUint32(8, true) !== id || view.getUint16(4, true) > 512) throw new Error('Invalid or stale USB response.');
          }
        }
        if (reply.length !== 12 + new DataView(reply.buffer).getUint16(4, true)) throw new Error('USB response length mismatch.');
        if (reply[6]) throw new Error(['', 'USB not ready. Hold POWER for 1.5 seconds and reconnect.', 'Device busy with another updater.', 'Malformed USB request.'][reply[6]] ?? 'Unknown USB result.');
        return reply.slice(12);
      }, timeout);
    } catch (error) {
      this.event('usb-error', { operation: op, message: (error as Error).message });
      this.invalidate(error as Error); await this.retire(); throw error;
    } finally { this.rpcBusy = false; }
  }
  async open(selected: OtaUsbDevice): Promise<OtaInfo> {
    await this.close();
    if (selected.vendorId !== USB_ID.vendorId || selected.productId !== USB_ID.productId || selected.productName !== 'NHR10-C' || !/^NHR10-[0-9A-F]{12}$/.test(selected.serialNumber ?? ''))
      throw new Error('Select the NHR10-C WebUSB device with a canonical serial number.');
    if (selected.opened) throw new Error('USB handle is still open. Close the other updater or reconnect the cable.');
    this.device = selected; this.disconnected = false;
    this.usb.addEventListener('disconnect', this.disconnectListener);
    try {
      await this.bounded('open', async live => {
        await selected.open();
        try { live(); } catch (error) { await selected.close().catch(() => undefined); throw error; }
      });
      if (selected.configuration?.configurationValue !== 1) await this.bounded('configuration', () => selected.selectConfiguration(1));
      const iface = selected.configuration?.interfaces.find(i => i.interfaceNumber === 0 && i.alternate.interfaceClass === 0xff);
      if (selected.configuration?.configurationValue !== 1 || !iface || !['in', 'out'].every(direction => iface.alternate.endpoints.some(e => e.direction === direction && e.type === 'bulk' && e.endpointNumber === 1 && e.packetSize === 64)))
        throw new Error('Unsupported USB interface or endpoints. Windows must use WinUSB for NHR10-C.');
      await this.bounded('claim interface', () => selected.claimInterface(0));
      const hello = await this.rpc(1);
      if (hello.length !== 4 || !(this.peer = new DataView(hello.buffer).getUint32(0, true))) throw new Error('Invalid USB peer token.');
      const info = await this.info();
      if (info.product !== 'NHR10-C' || info.usb !== 'webusb' || info.id !== selected.serialNumber) throw new Error('USB identity does not match the reader.');
      return info;
    } catch (error) { await this.close(); throw error; }
  }
  async info() { return parseInfo(await this.rpc(2)); }
  async status(timeout?: number) { return parseStatus(await this.rpc(3, new Uint8Array(), timeout)); }
  async write(frame: Uint8Array) { await this.rpc(4, frame); }
  async waitStatus(accept: (status: OtaStatus) => boolean, timeout: number, cancelled: () => boolean) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (cancelled()) throw new Error('Cancelled');
      const status = await this.status(Math.min(this.timeout, Math.max(1, deadline - Date.now())));
      if (accept(status)) return status;
      await otaSleep(2);
    }
    throw new Error('USB flash acknowledgement timed out. Reconnect and restart from the beginning.');
  }
  disconnect() {
    this.event('disconnect-request', { transport: 'usb' });
    this.invalidate(new Error('USB session closed.')); void this.retire();
  }
  private async retire() {
    if (this.retiring) return this.retiring;
    const device = this.device, peer = this.peer; this.peer = undefined;
    this.retiring = (async () => {
      if (!device?.opened) return;
      if (peer) {
        try { await withTimeout(device.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: 0x32, value: peer & 0xffff, index: peer >>> 16 }), 1000, 'USB peer retirement timed out.'); }
        catch { /* Removed/rebooted peers need no further reply. */ }
      }
      try { await withTimeout(device.close(), 2000, 'USB close timed out.'); } catch { /* Retire even if OS completion arrives late. */ }
    })();
    try { await this.retiring; } finally { this.retiring = undefined; }
  }
  async close() {
    ++this.generation; this.usb.removeEventListener('disconnect', this.disconnectListener);
    this.invalidate(new Error('USB session closed.')); await this.retire();
  }
  async reconnect() {
    const serial = this.device?.serialNumber;
    await this.close(); await otaSleep(2300);
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const devices = await withTimeout(this.usb.getDevices(), this.timeout, 'USB device discovery timed out.');
      const selected = devices.find(d => d.vendorId === USB_ID.vendorId && d.productId === USB_ID.productId && d.serialNumber === serial);
      if (selected) { try { return await this.open(selected); } catch { /* Re-enumeration/startup may still be underway. */ } }
      await otaSleep(800);
    }
    throw new Error('USB reconnect failed. Restore power or reconnect by BLE if the installed profile changed USB mode.');
  }
}
