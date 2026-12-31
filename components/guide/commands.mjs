// Keep the offline manual, published catalogue and in-app examples on the same parser.
export const plain = element => element.textContent.replace(/\s+/g, ' ').trim();

export function readCommands(document) {
  const rows = [...document.querySelectorAll('#command-table tbody tr')];
  return rows.map(row => {
    const cells = row.querySelectorAll('td');
    const label = cells[0].querySelector('code').textContent;
    const names = label === 'SF custom' ? ['SF'] : label.split(/\s*\/\s*/);
    const examples = [];
    for (const element of cells[1].querySelectorAll('code.payload')) {
      for (const raw of element.textContent.split('\n')) {
        const direction = raw.startsWith('RX:') ? 'receive' : 'send';
        const value = raw.replace(/^(RX|TX):\s*/, '').trim();
        examples.push({ direction, payload: value.startsWith('{') ? JSON.parse(value) : value });
      }
    }
    if (names.includes('live_tags')) examples.forEach(example => { example.direction = 'receive'; });
    return { names, label, category: row.dataset.group, support: plain(cells[0].querySelector('.tag')), examples, contract: plain(cells[2]) };
  });
}
