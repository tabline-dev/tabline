export function offlinePage(lastSeen: Date | null): string {
  const seen =
    lastSeen === null
      ? 'It has not connected since the relay started.'
      : `Last seen ${lastSeen.toISOString()}.`;
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Board offline</title>',
    '<style>body{font-family:system-ui,sans-serif;margin:3rem auto;max-width:32rem;padding:0 1rem;color:#333}</style>',
    '</head>',
    '<body>',
    '<h1>The board is offline</h1>',
    `<p>${seen}</p>`,
    '<p>Start <code>tabline board</code> on its machine and reload this page.</p>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
