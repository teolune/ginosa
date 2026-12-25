/** The labels' letters, 5 × 7 dots, drawn for ginosa: 0–9, #, x and y. */
const DRAWN = [
  '01110 10001 10011 10101 11001 10001 01110',
  '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00110 01000 10000 11111',
  '11110 00001 00001 01110 00001 00001 11110',
  '00010 00110 01010 10010 11111 00010 00010',
  '11111 10000 11110 00001 00001 10001 01110',
  '00110 01000 10000 11110 10001 10001 01110',
  '11111 00001 00010 00100 01000 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110',
  '01110 10001 10001 01111 00001 00010 01100',
  '01010 01010 11111 01010 11111 01010 01010',
  '00000 00000 10001 01010 00100 01010 10001',
  '00000 00000 10001 10001 01111 00001 01110'
]
export const HASH = 10
export const LETTER_X = 11
export const LETTER_Y = 12

/** Whether dot (x, y) of a letter is on. */
export function dotOn(letter: number, x: number, y: number): boolean {
  return DRAWN[letter]?.split(' ')[y]?.[x] === '1'
}

/** Two numbers a letter: rows 0–5 (5 bits each, the first row lowest), then row 6. */
const PACKED = DRAWN.map((rows) => {
  const bits = rows.split(' ').map((r) => parseInt([...r].reverse().join(''), 2))
  return [bits.slice(0, 6).reduce((sum, b, i) => sum + b * 2 ** (5 * i), 0), bits[6]!]
})

export const FONT_WGSL = `
fn blobDot(letter: i32, x: i32, y: i32) -> bool {
  var font = array<vec2u, ${PACKED.length}>(${PACKED.map(([a, b]) => `vec2u(${a}u, ${b}u)`).join(', ')});
  let l = font[clamp(letter, 0, ${PACKED.length - 1})];
  let row = select((l.x >> u32(y * 5)) & 31u, l.y, y == 6);
  return ((row >> u32(x)) & 1u) == 1u;
}
`
