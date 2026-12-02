/**
 * Asks an address for what it has, once: a build asks for a page or a post
 * as many times as it is quoted. What could not be read is asked for again.
 */
export function once<T>(
  ask: (address: string) => Promise<T>,
): (address: string) => Promise<T> {
  const asked = new Map<string, Promise<T>>()
  return (address) => {
    let answer = asked.get(address)
    if (!answer) {
      answer = ask(address)
      answer.catch(() => asked.delete(address))
      asked.set(address, answer)
    }
    return answer
  }
}
