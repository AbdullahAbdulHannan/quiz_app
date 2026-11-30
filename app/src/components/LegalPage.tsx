import React from 'react';
import Constants from 'expo-constants';
import { Body, Card, H1, H2, Screen, Sub } from './ui';

export const supportEmail: string =
  ((Constants.expoConfig?.extra as { supportEmail?: string } | undefined)?.supportEmail as string) || 'support@example.com';

export interface LegalSection {
  title: string;
  body: string[];
}

export function LegalPage({ title, updated, sections }: { title: string; updated: string; sections: LegalSection[] }) {
  return (
    <Screen>
      <H1>{title}</H1>
      <Sub>Last updated {updated}</Sub>
      {sections.map((s) => (
        <Card key={s.title}>
          <H2>{s.title}</H2>
          {s.body.map((p, i) => (
            <Body key={i} size={14}>{p}</Body>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
