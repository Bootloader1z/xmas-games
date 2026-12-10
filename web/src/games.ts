// Mirrors `Game` in src/room.rs. Option order must match the server's choice numbers.
export interface GameDef {
  id: string
  title: string
  rule: string
  opts: string[]
  hint: string // finishes "... when the clock hits zero."
  tvDraw: string
  phoneDraw: string
  win: string
  reveal: (label: string) => string
  landed: (label: string) => string
  /** The option that scored, given the drawn result. */
  winner: (result: number) => number
  /** Quizzes and Majority Rules show the server's question and its answers instead of fixed options. */
  quiz?: boolean
  /** Tap games have no options: players tap one big button and the server scores the taps. */
  kind?: 'tap' | 'freeze' | 'light'
  /** Phone hint under the title while picking. */
  tip?: string
}

export const COLORS = ['#2f6fb5', '#f6c343', '#d1343f'] // Blue, Yellow, Red
// Roulette: the color of each of the 12 slots (0 red, 1 black, 2 green). Must match ROULETTE_COLOR in src/room.rs.
export const ROULETTE = [2, 0, 1, 0, 1, 0, 1, 2, 1, 0, 1, 0]
export const ROULETTE_COLORS = ['#d1343f', '#1b1b1b', '#2e9e5b'] // Red, Black, Green
/** The option a draw result stands for: a roulette slot is a color, every other result is its own option. */
export const faceOf = (game: string, r: number) => (game === 'roulette' ? ROULETTE[r] : r)

/** How the host's game picker groups the games. A game missing here still shows, under "Other". */
export const CATEGORIES: { name: string; ids: string[] }[] = [
  { name: 'Luck', ids: ['headtail', 'rps', 'colors', 'roulette'] },
  { name: 'Reflex', ids: ['taprace', 'light', 'freeze'] },
  { name: 'Think', ids: ['majority', 'odd'] },
  { name: 'Christmas & New Year', ids: ['christmas', 'carols', 'newyear', 'food'] },
  { name: 'Family', ids: ['family', 'kids'] },
  { name: 'Bible', ids: ['bible', 'verses'] },
]

export const GAMES: Record<string, GameDef> = {
  headtail: {
    id: 'headtail',
    title: 'Head or Tail?',
    rule: 'Pick a side. If the coin lands there, you score.',
    opts: ['HEAD', 'TAIL'],
    hint: 'The coin flies',
    tvDraw: 'Here it goes…',
    phoneDraw: 'Flipping…',
    win: 'Correct!',
    reveal: (l) => `It's ${l}!`,
    landed: (l) => `The coin landed on ${l}.`,
    winner: (r) => r,
  },
  rps: {
    id: 'rps',
    title: 'Rock Paper Scissors',
    rule: 'Beat the house. Paper beats rock, rock beats scissors, scissors beats paper. A tie scores 250.',
    opts: ['ROCK', 'PAPER', 'SCISSORS'],
    hint: 'The house plays',
    tvDraw: 'Rock… paper… scissors…',
    phoneDraw: 'The house is choosing…',
    win: 'You win!',
    reveal: (l) => `House: ${l}!`,
    landed: (l) => `The house played ${l}.`,
    winner: (r) => (r + 1) % 3,
  },
  colors: {
    id: 'colors',
    title: 'Primary Colors',
    rule: 'Pick a color. If the wheel stops on it, you score.',
    opts: ['BLUE', 'YELLOW', 'RED'],
    hint: 'The wheel spins',
    tvDraw: 'Round and round…',
    phoneDraw: 'Spinning…',
    win: 'Correct!',
    reveal: (l) => `It's ${l}!`,
    landed: (l) => `The wheel stopped on ${l}.`,
    winner: (r) => r,
  },
  majority: {
    id: 'majority',
    title: 'Majority Rules',
    rule: 'Pick the answer you think most players will pick. Match the crowd to score.',
    opts: ['A', 'B'],
    hint: 'The votes are counted',
    tvDraw: '',
    phoneDraw: '',
    win: 'With the crowd!',
    reveal: () => 'The crowd says…',
    landed: () => 'Most players picked this.',
    winner: (r) => r,
    quiz: true,
  },
  roulette: {
    id: 'roulette',
    title: 'Color Roulette',
    rule: 'Pick Red, Black or Green. If the wheel stops on your color, you score. Green is rare and pays 1000.',
    opts: ['RED', 'BLACK', 'GREEN'],
    hint: 'The wheel spins',
    tvDraw: 'Round and round…',
    phoneDraw: 'Spinning…',
    win: 'Correct!',
    reveal: (l) => `It's ${l}!`,
    landed: (l) => `The wheel stopped on ${l}.`,
    winner: (r) => ROULETTE[r],
  },
  light: {
    id: 'light',
    title: 'Red Light, Green Light',
    rule: 'Tap on GREEN. Freeze on RED. If you tap on red, you are out. The most taps wins.',
    opts: [],
    hint: 'The taps are counted',
    tvDraw: '',
    phoneDraw: '',
    win: 'Nice reflexes!',
    reveal: () => 'Time!',
    landed: () => '',
    winner: () => 0,
    kind: 'light',
    tip: 'Tap on GREEN. Stop on RED!',
  },
  taprace: {
    id: 'taprace',
    title: 'Tap Race',
    rule: 'Tap the big button as fast as you can. The most taps scores the most.',
    opts: [],
    hint: 'The taps are counted',
    tvDraw: '',
    phoneDraw: '',
    win: 'Fast fingers!',
    reveal: () => 'Time!',
    landed: () => '',
    winner: () => 0,
    kind: 'tap',
    tip: 'Tap as fast as you can!',
  },
  freeze: {
    id: 'freeze',
    title: 'Countdown Freeze',
    rule: 'Watch the clock. It hides halfway down. Tap when you think it reaches zero.',
    opts: [],
    hint: 'The clock is revealed',
    tvDraw: '',
    phoneDraw: '',
    win: 'Great timing!',
    reveal: () => 'Freeze!',
    landed: () => '',
    winner: () => 0,
    kind: 'freeze',
    tip: 'Tap when you think the clock hits zero.',
  },
  christmas: quizDef('christmas', 'Christmas Trivia'),
  family: quizDef('family', 'Family Fun'),
  kids: quizDef('kids', 'Kids Easy'),
  bible: quizDef('bible', 'Bible Quiz'),
  odd: quizDef('odd', 'Odd One Out', 'Four pictures, one does not belong. Tap the odd one. Faster = more points.'),
  carols: quizDef('carols', 'Christmas Carols'),
  newyear: quizDef('newyear', 'New Year Quiz'),
  food: quizDef('food', 'Noche Buena Quiz'),
  verses: quizDef('verses', 'Name the Verse', 'Read the verse and tap where it is from. Faster = more points.'),
}

function quizDef(id: string, title: string, rule = 'Read the question and tap the right answer. Faster answer = more points.'): GameDef {
  return {
    id,
    title,
    rule,
    opts: ['A', 'B', 'C', 'D'],
    hint: 'The answer shows',
    tvDraw: '',
    phoneDraw: '',
    win: 'Correct!',
    reveal: () => 'The answer is…',
    landed: () => 'That was the right answer.',
    winner: (r) => r,
    quiz: true,
  }
}
