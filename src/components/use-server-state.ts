import * as React from "react";

/** State seeded by the server render, and reset whenever a fresh one arrives (router.refresh). */
export function useServerState<T>(server: T) {
  const [seen, setSeen] = React.useState(server);
  const [value, setValue] = React.useState(server);
  if (seen !== server) {
    setSeen(server);
    setValue(server);
  }
  return [value, setValue] as const;
}
