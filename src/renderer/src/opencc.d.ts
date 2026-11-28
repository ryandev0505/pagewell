// opencc-js ships its dictionaries as modules without type declarations.
declare module 'opencc-js/dict/*' {
  /** OpenCC dictionary text: "source replacement|source replacement|..." */
  const dict: string
  export default dict
}
