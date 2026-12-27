// New grade contracts use at most hundredths, including table credits.
// Count those units exactly, but never quantise a finer legacy award.
export function sumMarks(marks: number[]) {
  let units = 0;
  for (const mark of marks) {
    const hundredths = Math.round(mark * 100);
    if (hundredths / 100 !== mark) return marks.reduce((sum, value) => sum + value, 0);
    units += hundredths;
  }
  return units / 100;
}
