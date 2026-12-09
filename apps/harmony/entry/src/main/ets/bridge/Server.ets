import server from 'libnexttodo_harmony.so';

/** A failure the server's code words for the user (`for_user`): it goes to the page as it is. */
export class Said extends Error {
}

function said<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    throw new Said((e as Error).message);
  }
}

/** What an attachment called `name` is called as a file. */
export const fileName = (name: string): string => said(() => server.fileName(name));

/** Has the server's code speak `language`, the app's, from now on. */
export const speak = (language: string): void => server.speak(language);
