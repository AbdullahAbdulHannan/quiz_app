import React, { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { Video } from 'lucide-react-native';
import { Button, Notice } from '@/components/ui';
import { countdown, fmtDateTime } from '@/lib/format';
import type { TutorSession } from '@/lib/types';

// The Google Meet link is only released by the server inside the join window (10 minutes before the start by default).
// Until then the button is disabled and shows when it opens; it enables itself, and asks for the link, when the time comes.
export function SessionJoin({ s, onOpen }: { s: TutorSession; onOpen?: () => void }) {
  const [now, setNow] = useState(Date.now());
  const opensIn = s.joinOpensAt - now;
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // The device clock may differ from the server's, so ask the server once the window should be open.
  useEffect(() => {
    if (!s.canJoin && now >= s.joinOpensAt && now < s.joinClosesAt) onOpen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now >= s.joinOpensAt]);

  if (now > s.joinClosesAt) return <Notice tone="gray">The join window for this session has closed.</Notice>;
  if (s.canJoin && s.meetingLink) {
    return <Button small variant="success" icon={Video} label="Join Google Meet" onPress={() => void Linking.openURL(s.meetingLink)} />;
  }
  if (opensIn > 0) {
    return (
      <>
        <Button small variant="secondary" icon={Video} label={`Join opens in ${countdown(opensIn)}`} disabled onPress={() => undefined} />
        <Notice tone="green">Confirmed. You can join from {fmtDateTime(s.joinOpensAt)}. We will remind you.</Notice>
      </>
    );
  }
  return <Notice tone="honey">Your session is about to start. The tutor is adding the Google Meet link. It will appear here.</Notice>;
}
