// أحمد and احمد are the same name in a search.
export function plainAlef(value: string) {
  return value.toLowerCase().replace(/[أإآ]/g, 'ا');
}

// % and _ mean "anything" in a database search.
export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
