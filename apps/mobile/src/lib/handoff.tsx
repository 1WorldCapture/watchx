import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

/** A message another screen asks the chat screen to send, such as a question about one update. */
interface Handoff {
  prompt: string | null;
  setPrompt: (prompt: string | null) => void;
}

const HandoffContext = createContext<Handoff | null>(null);

export function HandoffProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<string | null>(null);
  const value = useMemo(() => ({ prompt, setPrompt }), [prompt]);
  return <HandoffContext.Provider value={value}>{children}</HandoffContext.Provider>;
}

export function useHandoff(): Handoff {
  const handoff = useContext(HandoffContext);
  if (!handoff) throw new Error("useHandoff must be used inside HandoffProvider");
  return handoff;
}
