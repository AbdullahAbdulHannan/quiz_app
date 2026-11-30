import React from 'react';
import { View } from 'react-native';
import { Ban, Calculator, Clock, EyeOff, Smartphone, Users, Zap } from 'lucide-react-native';
import { Body, Card, H2, Row } from '@/components/ui';
import { C } from '@/lib/theme';

const RULES = [
  { icon: Ban, bad: true, text: 'Do not use AI tools or chatbots (ChatGPT, Gemini, Claude, Copilot and the like), search engines, or notes.' },
  { icon: Users, bad: true, text: 'No help from friends, family or anyone else. Help is not allowed. You must answer on your own.' },
  { icon: Calculator, bad: false, text: 'A calculator is allowed.' },
  { icon: EyeOff, bad: true, text: 'No screenshots, screen recording or photos of the questions. Your name is shown on every question.' },
  { icon: Clock, bad: false, text: 'Each question has a timer. You cannot go back, and the next question starts automatically.' },
  { icon: Zap, bad: false, text: 'Correct answers earn points. The faster you answer, the more points you get.' },
  { icon: Smartphone, bad: false, text: 'Stay in the app. Keep your screen on and your internet connected.' },
];

export function ContestRules() {
  return (
    <Card>
      <H2>Contest rules</H2>
      {RULES.map((r, i) => (
        <Row key={i} gap={10} style={{ alignItems: 'flex-start' }}>
          <View style={{ marginTop: 2 }}>
            <r.icon size={18} color={r.bad ? C.red : C.green} />
          </View>
          <View style={{ flex: 1 }}>
            <Body size={14}>{r.text}</Body>
          </View>
        </Row>
      ))}
      <Body size={13} color={C.sub}>Players who break these rules can lose their score and certificate.</Body>
    </Card>
  );
}
