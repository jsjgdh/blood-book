export interface Token {
  type: 'plain' | 'kw' | 'type' | 'fn' | 'str' | 'num' | 'attr' | 'comment' | 'variant';
  text: string;
}

const KEYWORDS = new Set([
  'namespace', 'pub', 'priv', 'fn', 'let', 'mut', 'move', 'view', 'struct', 'enum',
  'linear', 'type', 'where', 'impl', 'for', 'in', 'if', 'else', 'is', 'match', 'loop',
  'while', 'break', 'continue', 'return', 'needs', 'fails', 'fail', 'provide', 'service',
  'layer', 'bundle', 'try', 'catch', 'defer', 'errdefer', 'test', 'assert', 'scope',
  'fork', 'all', 'race', 'true', 'false', 'self', 'Self',
]);

const BUILTIN_TYPES = new Set([
  'u8', 'u16', 'u32', 'u64', 'i8', 'i16', 'i32', 'i64', 'f32', 'f64', 'bool', 'str',
  'Vec', 'Map', 'Set', 'Option', 'Result', 'Box', 'Bytes', 'Shared', 'Channel', 'Sink',
  'Task', 'Mutex', 'Atomic', 'Ordering', 'NotFound', 'Malformed', 'Overflow', 'Arena',
  'Host', 'Fs', 'MemFs', 'SimFs', 'SimDisk', 'Clock', 'Stdio', 'Env', 'IoError', 'Fd',
  'Month', 'Airlock', 'Door', 'State', 'Action', 'Point', 'Shape', 'Pair', 'Orbit',
  'Prefs', 'Msg', 'TooBig', 'Model', 'Proof', 'View', 'Cmds',
]);

export function tokenizeBloodLine(line: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < line.length) {
    // Line comment
    if (line[i] === '/' && line[i + 1] === '/') {
      tokens.push({ type: 'comment', text: line.slice(i) });
      break;
    }

    // Byte string or normal string
    if ((line[i] === 'b' || line[i] === 'r') && line[i + 1] === '"') {
      let j = i + 2;
      while (j < line.length && line[j] !== '"') {
        if (line[j] === '\\') j++;
        j++;
      }
      tokens.push({ type: 'str', text: line.slice(i, j + 1) });
      i = j + 1;
      continue;
    }

    if (line[i] === '"') {
      let j = i + 1;
      while (j < line.length && line[j] !== '"') {
        if (line[j] === '\\') j++;
        j++;
      }
      tokens.push({ type: 'str', text: line.slice(i, j + 1) });
      i = j + 1;
      continue;
    }

    // Char literal
    if (line[i] === "'") {
      let j = i + 1;
      while (j < line.length && line[j] !== "'") {
        if (line[j] === '\\') j++;
        j++;
      }
      tokens.push({ type: 'str', text: line.slice(i, j + 1) });
      i = j + 1;
      continue;
    }

    // Attribute @derive, @cli.Command, @tag
    if (line[i] === '@') {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_.]/.test(line[j])) j++;
      tokens.push({ type: 'attr', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Dot-shorthand enum variant like .Some, .None, .Ok, .Err, .Shut, .Dark
    if (line[i] === '.' && i + 1 < line.length && /[A-Z]/.test(line[i + 1])) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j++;
      tokens.push({ type: 'variant', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let j = i;
      while (j < line.length && /[0-9_.]/.test(line[j])) {
        if (line[j] === '.' && line[j + 1] === '.') break;
        j++;
      }
      tokens.push({ type: 'num', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers
    if (/[A-Za-z_]/.test(line[i])) {
      let j = i;
      while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (KEYWORDS.has(word)) {
        tokens.push({ type: 'kw', text: word });
      } else if (BUILTIN_TYPES.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push({ type: 'type', text: word });
      } else if (line[j] === '(' || line[j] === '<') {
        tokens.push({ type: 'fn', text: word });
      } else {
        tokens.push({ type: 'plain', text: word });
      }
      i = j;
      continue;
    }

    const pair = line.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '->', '=>', '&&', '||', '..'].includes(pair)) {
      tokens.push({ type: 'plain', text: pair });
      i += 2;
      continue;
    }
    tokens.push({ type: 'plain', text: line[i] });
    i++;
  }

  return tokens;
}
