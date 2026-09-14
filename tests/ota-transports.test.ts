import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OtaBleTransport } from '../services/otaBleTransport';
import { OtaUsbDevice, OtaUsbTransport, usbRequest, USB_ID } from '../services/otaUsbTransport';
import { OTA_UUID, makeFrame } from '../services/otaProtocol';
import { statusBytes, testInfo } from './ota-fixtures';
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function bleFixture(timeout = 10000) {
  const ack = Object.assign(new EventTarget(), { value: new DataView(new ArrayBuffer(0)), startNotifications: vi.fn(async () => ack), stopNotifications: vi.fn(async () => ack) });
  const snapshot = { state: 2, source: 1, error: 0, seq: 77, offset: 232, total: 901 };
  const statusReader = { readValue: vi.fn(async () => new DataView(statusBytes(snapshot).buffer)) };
  const infoReader = { readValue: vi.fn(async () => new DataView(new TextEncoder().encode(JSON.stringify(testInfo)).buffer)) };
  const writer = { writeValueWithResponse: vi.fn(async () => undefined) };
  const device = Object.assign(new EventTarget(), { id: 'browser-device', gatt: { connected: true, disconnect: vi.fn(() => { device.gatt.connected = false; device.dispatchEvent(new Event('gattserverdisconnected')); }) } });
  const server = { getPrimaryService: vi.fn(async () => ({ getCharacteristic: vi.fn(async uuid => ({ [OTA_UUID.write]: writer, [OTA_UUID.status]: statusReader, [OTA_UUID.info]: infoReader, [OTA_UUID.ack]: ack })[uuid]) })) };
  const session = { device, canonicalId: testInfo.id, getServer: vi.fn(async () => server), release: vi.fn() };
  const transport = new OtaBleTransport(session as any, vi.fn(), timeout);
  const notify = () => { ack.value = new DataView(statusBytes(snapshot).buffer); ack.dispatchEvent(new Event('characteristicvaluechanged')); };
  return { transport, ack, writer, device, snapshot, statusReader, session, notify };
}
it('subscribes to ACK before transfer, caches an early ACK and preserves the borrowed BLE link on close', async () => {
  const f = bleFixture(); await f.transport.open(); expect(f.ack.startNotifications).toHaveBeenCalledOnce();
  f.notify(); await f.transport.write(makeFrame(3, 77, 0, new Uint8Array(232)));
  expect((await f.transport.waitStatus(s => s.seq === 77, 10000, () => false)).offset).toBe(232);
  expect(f.statusReader.readValue).not.toHaveBeenCalled();
  await f.transport.close(); expect(f.ack.stopNotifications).toHaveBeenCalledOnce(); expect(f.device.gatt.disconnect).not.toHaveBeenCalled();
});
it('recovers a lost BLE notification by reading durable status without retransmitting DATA', async () => {
  const f = bleFixture(); await f.transport.open(); await f.transport.write(makeFrame(3, 77, 0, new Uint8Array(232)));
  const waiting = f.transport.waitStatus(s => s.seq === 77, 10000, () => false);
  await vi.advanceTimersByTimeAsync(500); expect((await waiting).offset).toBe(232);
  expect(f.writer.writeValueWithResponse).toHaveBeenCalledOnce(); expect(f.statusReader.readValue).toHaveBeenCalledOnce(); await f.transport.close();
});
it('retires hung BLE writes and ignores late completions', async () => {
  const f = bleFixture(30); await f.transport.open(); let finish!: () => void;
  f.writer.writeValueWithResponse.mockImplementation(() => new Promise(resolve => { finish = () => resolve(undefined); }));
  const write = f.transport.write(makeFrame(3, 1)).catch(error => error);
  await vi.advanceTimersByTimeAsync(31); expect((await write).message).toMatch(/timed out/); expect(f.device.gatt.disconnect).toHaveBeenCalledOnce();
  finish(); await expect(f.transport.write(makeFrame(3, 2))).rejects.toThrow(/retired/); await f.transport.close();
});
it('interrupts pending BLE I/O on an ordinary disconnect', async () => {
  const f = bleFixture(); await f.transport.open();
  f.statusReader.readValue.mockImplementation(() => new Promise(() => {}));
  const read = f.transport.status().catch(error => error); await Promise.resolve(); f.device.gatt.disconnect();
  expect((await read).message).toMatch(/disconnected/); await f.transport.close();
});

class UsbDevice implements OtaUsbDevice {
  vendorId = USB_ID.vendorId; productId = USB_ID.productId; productName = 'NHR10-C'; serialNumber = testInfo.id; opened = false;
  replies: DataView[] = []; writes: Uint8Array[] = []; split = 1024; corrupt = ''; shortWrite = false;
  configuration = { configurationValue: 1, interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 0xff, endpoints: ['in', 'out'].map(direction => ({ direction, type: 'bulk', endpointNumber: 1, packetSize: 64 })) } }] };
  open = vi.fn(async () => { this.opened = true; }); close = vi.fn(async () => { this.opened = false; });
  selectConfiguration = vi.fn(async () => undefined); claimInterface = vi.fn(async () => undefined);
  controlTransferOut = vi.fn(async () => undefined);
  transferOut = vi.fn(async (_: number, bytes: Uint8Array) => {
    this.writes.push(bytes.slice());
    const payload = bytes[3] === 1 ? new Uint8Array([0x78, 0x56, 0x34, 0x12]) : bytes[3] === 2 ? new TextEncoder().encode(JSON.stringify({ ...testInfo, max_frame: 512 })) : bytes[3] === 3 ? statusBytes({ state: 0, source: 0, error: 0, seq: 0, offset: 0, total: 0 }) : new Uint8Array();
    const reply = usbRequest(bytes[3], new DataView(bytes.buffer).getUint32(8, true), payload); reply[3] |= 0x80;
    if (this.corrupt === 'id') reply[8] ^= 1;
    if (this.corrupt === 'size') { reply[4] = 1; reply[5] = 2; }
    if (this.corrupt === 'busy') reply[6] = 2;
    if (this.corrupt === 'reserved') reply[7] = 1;
    for (let i = 0; i < reply.length; i += this.split) this.replies.push(new DataView(reply.slice(i, i + this.split).buffer));
    if (this.corrupt === 'multiple') this.replies = [new DataView(new Uint8Array([...reply, ...reply]).buffer)];
    return { status: 'ok', bytesWritten: bytes.length - (this.shortWrite ? 1 : 0) };
  });
  transferIn = vi.fn(async () => ({ status: 'ok', data: this.replies.shift() }));
}
function usbFixture() {
  const device = new UsbDevice();
  const usb = Object.assign(new EventTarget(), { requestDevice: vi.fn(async () => device), getDevices: vi.fn(async () => [device]) });
  return { device, usb, transport: new OtaUsbTransport(usb, vi.fn(), 100) };
}
it('encodes exact NX request fields in little endian', () => {
  expect([...usbRequest(4, 0x12345678, new Uint8Array([0xaa]))]).toEqual([78,88,1,4,1,0,0,0,0x78,0x56,0x34,0x12,0xaa]);
});
it.each([1, 7, 12, 64, 1024])('reassembles USB replies split every %i bytes and retires the exact peer', async split => {
  const { device, transport } = usbFixture(); device.split = split;
  expect((await transport.open(device)).id).toBe(testInfo.id); expect(device.claimInterface).toHaveBeenCalledWith(0);
  await transport.close(); await transport.close();
  expect(device.controlTransferOut).toHaveBeenCalledOnce(); expect(device.controlTransferOut).toHaveBeenCalledWith(expect.objectContaining({ request: 0x32, value: 0x5678, index: 0x1234 }));
  expect(device.opened).toBe(false);
});
it.each(['id', 'size', 'busy', 'reserved', 'multiple'])('retires invalid or stale USB replies: %s', async corrupt => {
  const { device, transport } = usbFixture(); await transport.open(device); device.corrupt = corrupt;
  await expect(transport.info()).rejects.toThrow(); expect(transport.disconnected).toBe(true); expect(device.opened).toBe(false); await transport.close();
});
it('never retries a short USB OUT', async () => {
  const { device, transport } = usbFixture(); await transport.open(device); device.shortWrite = true;
  const before = device.transferOut.mock.calls.length; await expect(transport.write(makeFrame(3, 1))).rejects.toThrow(/Incomplete/);
  expect(device.transferOut).toHaveBeenCalledTimes(before + 1);
});
it('retires a timed-out USB OUT and does not read its late response or overlap RPCs', async () => {
  const { device, transport } = usbFixture(); await transport.open(device); let finish!: (value: any) => void;
  device.transferOut.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const reads = device.transferIn.mock.calls.length;
  const work = transport.write(makeFrame(3, 77)).catch(error => error);
  await expect(transport.status()).rejects.toThrow(/already pending/);
  await vi.advanceTimersByTimeAsync(101); expect((await work).message).toMatch(/timed out/);
  finish({ status: 'ok', bytesWritten: 24 }); await Promise.resolve();
  expect(device.transferIn).toHaveBeenCalledTimes(reads); await expect(transport.info()).rejects.toThrow(/retired/); await transport.close();
});
it('interrupts an outstanding USB read on device removal', async () => {
  const { device, transport, usb } = usbFixture(); await transport.open(device);
  device.transferIn.mockImplementation(() => new Promise(() => {}));
  const work = transport.info().catch(error => error); await vi.advanceTimersByTimeAsync(1);
  usb.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
  expect((await work).message).toMatch(/removed/); expect(transport.disconnected).toBe(true); await transport.close();
});
it('rejects wrong USB hardware identity and endpoint packet size', async () => {
  const { device, transport } = usbFixture(); device.productName = 'Other device';
  await expect(transport.open(device)).rejects.toThrow(/Select/); expect(device.open).not.toHaveBeenCalled();
  device.productName = 'NHR10-C'; device.configuration.interfaces[0].alternate.endpoints[0].packetSize = 512;
  await expect(transport.open(device)).rejects.toThrow(/interface|endpoints/); expect(device.opened).toBe(false);
});
