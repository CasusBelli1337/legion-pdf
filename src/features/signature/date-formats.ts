/** Each choice shows the date it will stamp: today's. */
export function dateFormats(today: Date): { value: string; label: string }[] {
  const { format } = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' });
  const numbers = new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
  return [
    { value: 'MM/DD/YYYY', label: numbers.format(today) },
    { value: 'MMMM D, YYYY', label: format(today) },
  ];
}
