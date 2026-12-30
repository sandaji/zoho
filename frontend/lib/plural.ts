/** "1 invoice", "2 invoices" */
export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-KE")} ${count === 1 ? one : many}`;
