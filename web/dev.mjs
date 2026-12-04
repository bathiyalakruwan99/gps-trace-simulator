import { createServer } from 'vite'
import { createReceiver } from '../mock-receiver/server.mjs'
import { once } from 'node:events'

const receiver = createReceiver()
const port = Number(process.env.PORT ?? 8787)
try {
  receiver.listen(port, '127.0.0.1')
  await once(receiver, 'listening')
  console.log('Mock receiver listening at http://localhost:' + receiver.address().port + '/api/gps')
} catch (error) {
  if (error.code !== 'EADDRINUSE') throw error
  console.warn('Receiver port ' + port + ' is already in use. Using the existing service.')
}
try {
  const vite = await createServer()
  vite.httpServer.once('close', () => receiver.close())
  await vite.listen()
  vite.printUrls()
  vite.bindCLIShortcuts({ print: true })
} catch (error) {
  receiver.close()
  throw error
}
