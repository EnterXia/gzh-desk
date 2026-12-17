export function fail(status, message) {
  return Object.assign(new Error(message), { status })
}
