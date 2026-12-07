export function singleFlightByKey<K, T>(
  flights: Map<K, Promise<T>>,
  key: K,
  work: () => Promise<T>,
): Promise<T> {
  const existing = flights.get(key);
  if (existing) return existing;

  const task = Promise.resolve().then(work);
  flights.set(key, task);
  const clear = () => {
    if (flights.get(key) === task) flights.delete(key);
  };
  void task.then(clear, clear);
  return task;
}
