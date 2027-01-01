/**
 * Private exit-code contract between FleetServiceManager and its worker.
 * A worker uses this only after completing its SIGTERM/SIGINT shutdown;
 * an ordinary exit code 0 remains an unexpected termination and is restarted.
 */
export const FLEET_SERVICE_GRACEFUL_EXIT_CODE = 75;
