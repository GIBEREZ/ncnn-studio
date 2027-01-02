// A dependency-free client of the local Studio process. This file is also run by
// the Node runtime bundled with Electron. Never write logs to stdout.
const { createConnection } = require('node:net')
const { createInterface } = require('node:readline')
const [endpoint, op, name, json = '{}'] = process.argv.slice(2)
if (!/^[a-f0-9-]{36}$/.test(endpoint || '') || (op && !['list', 'call'].includes(op))) {
  console.error('Usage: studio.cjs <endpoint> [list | call <tool> <json>]')
  process.exit(2)
}
const socket = createConnection('\\\\.\\pipe\\ncnn-studio-' + endpoint)
socket.on('error', () => {
  console.error('NCNN Studio is unavailable. Open Studio and enable Agent integration.')
  process.exitCode = 1
})
socket.on('close', () => process.exit(process.exitCode || 0))
process.stdout.on('error', () => socket.destroy())
process.stdin.on('error', () => socket.destroy())
if (!op) {
  socket.pipe(process.stdout)
  process.stdin.pipe(socket)
} else {
  function send(method, params, id) {
    socket.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  }
  const args = op === 'call' ? JSON.parse(json) : {}
  send(
    'initialize',
    { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'studio-cli', version: '1' } },
    1
  )
  createInterface({ input: socket }).on('line', (line) => {
    const reply = JSON.parse(line)
    if (reply.id === 1 && reply.result) {
      send('notifications/initialized', {})
      if (op === 'list') send('tools/list', {}, 2)
      else send('tools/call', { name, arguments: args }, 2)
    } else if (reply.id !== undefined) {
      if (reply.error || reply.result?.isError) process.exitCode = 1
      process.stdout.write(JSON.stringify(reply.error || reply.result, null, 2) + '\n', () => socket.end())
    }
  })
}
