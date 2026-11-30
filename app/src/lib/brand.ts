// The only place the app name lives in code. The name "QuizHive" is a working title:
// change APP_NAME here (and "name"/"slug" in app.json) when the final name is chosen.
export const APP_NAME = 'QuizHive';
export const TAGLINE = 'Free live quiz contests';
export const HASHTAG = APP_NAME.replace(/[^A-Za-z0-9]/g, '');

export interface ShareInfo {
  contestTitle: string;
  rank: number;
  participants: number;
  percent: number;
  completed?: boolean;
}

// The default caption that goes with a shared certificate. It doubles as marketing: anyone who sees the post
// learns that contests are free and where to join.
export function certificateCaption(i: ShareInfo, shareUrl: string): string {
  const place = i.rank === 1 ? 'finished 1st' : i.rank <= 3 ? `finished #${i.rank}` : `ranked #${i.rank} of ${i.participants}`;
  const lines = [
    i.completed
      ? `🎓 I completed "${i.contestTitle}" on ${APP_NAME} and scored ${i.percent}%!`
      : i.rank <= 3
      ? `🏆 I ${place} out of ${i.participants} players in "${i.contestTitle}" on ${APP_NAME} with ${i.percent}% correct!`
      : `🎓 I took part in "${i.contestTitle}" on ${APP_NAME} and scored ${i.percent}% (${place}).`,
    `Live quiz contests are 100% FREE. Think you can beat my score? 🧠⚡`,
    shareUrl ? `Join the next contest: ${shareUrl}` : `Search "${APP_NAME}" and join the next contest!`,
    `#${HASHTAG} #Quiz #Certificate #FreeContest`,
  ];
  return lines.join('\n\n');
}
