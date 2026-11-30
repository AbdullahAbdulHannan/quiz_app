import React from 'react';
import { LegalPage, supportEmail } from '@/components/LegalPage';

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="30 November 2026"
      sections={[
        {
          title: 'What we collect',
          body: [
            'Your name, email and a scrambled (hashed) password when you sign up.',
            'Your contest entries, answers and scores, and a note when the app detects a screenshot attempt during a live question.',
            'Tutoring bookings: the topic and notes you write, the time you pick, and the meeting link.',
            'Math chat history includes your sent questions, edited transcriptions and worked answers. It is saved under your account so you can reopen and continue a chat.',
            'Payment details we need to match your payment: the session, the amount, and the transaction ID you enter. We never see or store your card number.',
          ],
        },
        {
          title: 'Who else handles your data',
          body: [
            'Hosting: your account and data are stored with Supabase.',
            'Card payments: handled by Creem. They process your card; we only learn whether the payment succeeded.',
            'Video sessions: held on Google Meet; the link is shared with you shortly before the session.',
            'Math Solver sends your current question, any attached image and relevant earlier turns in the same chat to Groq for transcription and solving. QuizHive stores the chat text, worked answers and a usage count.',
            'Email: confirmations, reminders and password codes are sent through Resend.',
            'We do not sell your data and we do not show ads.',
          ],
        },
        {
          title: 'How we use it',
          body: [
            'To run contests and leaderboards, confirm payments and bookings, send you the emails above, and keep the app working and safe.',
            'Other players see your display name (and your rank and score) on contest leaderboards, including past contests, and on your certificates. Change it any time in Profile.',
          ],
        },
        {
          title: 'Deleting your data',
          body: [
            'Open Profile and choose Delete account. This permanently removes your account, contest history, math chats, bookings and payment records from our database.',
          ],
        },
        {
          title: 'Contact',
          body: [`Privacy questions: ${supportEmail}`],
        },
      ]}
    />
  );
}
