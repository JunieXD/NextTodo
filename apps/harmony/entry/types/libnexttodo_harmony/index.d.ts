// What crates/harmony gives the app, as its `#[napi]` functions are named in JavaScript.
export const fileName: (name: string) => string;
export const speak: (language: string) => void;
