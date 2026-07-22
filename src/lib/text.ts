// The model occasionally writes markdown emphasis in its prose (it doesn't know it's
// rendering into plain text) — strip it so "**Likely a cold**" doesn't show literal
// asterisks. Applied at render time; the raw text in state/history stays untouched so
// the LLM sees its own original words on later turns.
export function stripMarkdown(text: string): string {
  return text.replace(/\*\*(.*?)\*\*/g, "$1").replace(/\*(.*?)\*/g, "$1");
}
