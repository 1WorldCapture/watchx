// Stable, local topic portraits: no third-party requests as the timeline scrolls.
const landscapes = [
  ["#94d5ff", "#4289ed", "#143a91"], ["#ffcca6", "#fb8060", "#9b3657"],
  ["#8de4d7", "#15ac9c", "#075563"], ["#323675", "#7766dc", "#14183d"],
  ["#eed0fc", "#b284ef", "#6035ad"], ["#ffe8a4", "#8fc096", "#206655"],
] as const;

/** The 40×40 landscape drawn for a topic, derived from its ID so every client draws the same one. */
export function topicPortrait(id: string) {
  let seed = 0;
  for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const [sky, hills, foreground] = landscapes[seed % landscapes.length]!;
  return {
    sky,
    hills,
    foreground,
    mirrored: seed % 2 === 1,
    sunY: 11 + seed % 5,
    hillsPath: seed % 3 ? "M0 23 12 10 28 27 40 15V40H0Z" : "M0 14Q8 11 19 22T40 15V40H0Z",
    foregroundPath: "M0 27Q11 31 23 23T40 20V40H0Z",
  };
}
