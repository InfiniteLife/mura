const { createInterface } = require('node:readline')
createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line)
  if (!message.id) return
  if (message.method === 'exit') process.exit(7)
  else if (message.method === 'reject') process.stdout.write(JSON.stringify({ id: message.id, error: { code: -32602, message: 'Invalid request' } }) + '\n')
  else process.stdout.write(JSON.stringify({ id: message.id, result: { received: message.params } }) + '\n')
})
