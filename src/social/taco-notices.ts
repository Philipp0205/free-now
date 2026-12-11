export type TacoLine = { text: string; type: "points" | "level"; level: number; name: string; points: number };

/** The words and meta of a stored taco body, or null when it is not one. Old taco lines still render in chats. */
export function readTacoBody(body: string): TacoLine | null {
  try {
    const line = JSON.parse(body) as TacoLine;
    return typeof line?.text === "string" && (line.type === "points" || line.type === "level") ? line : null;
  } catch {
    return null;
  }
}
