import net from 'node:net';

/**
 * Obtain an OS-selected loopback TCP port for a short-lived Electron CDP server.
 *
 * The socket is closed before Electron starts listening. This follows the
 * normal free-port handoff pattern; using port 0 avoids the overlapping,
 * PID-modulo port pools shared by process-isolated renderer tests.
 */
export async function getAvailableCdpPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise((resolve) => server.close(resolve));
    throw new Error('Could not obtain an ephemeral CDP port address.');
  }

  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  return address.port;
}
