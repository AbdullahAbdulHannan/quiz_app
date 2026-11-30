import React from 'react';
import { LegalPage, supportEmail } from '@/components/LegalPage';

export default function Terms() {
  return (
    <LegalPage
      title="Terms of use"
      updated="15 November 2026"
      sections={[
        {
          title: 'Contests are free',
          body: [
            'Joining and playing contests costs nothing. Contests have no cash prizes and no entry fee. Scores and leaderboards are for fun and practice.',
            'Play fairly: one account per person, answer on your own, and do not use bots, AI assistants or tools that interfere with the app. Screenshots, screen recordings and photos of questions are not allowed during a live contest, and your name is shown faintly on the questions so any leak can be traced. We may remove scores, certificates or accounts that break these rules.',
            'Certificates: players who answer at least half of a contest\'s questions get a certificate of participation and a certificate of position showing their rank and percentage score. You may share or download them.',
          ],
        },
        {
          title: 'Paid services',
          body: [
            '1-to-1 tutoring sessions are paid. Prices are shown before you pay, in PKR or, for card payments, in USD.',
            'Tutoring: a booking holds your time slot for 30 minutes while you pay. After your payment is confirmed you get a video link in the app. If we have to cancel a paid session, you are refunded in full or can pick a new time.',
            'Payments in PKR are confirmed by us from the transaction ID you enter, so enter it correctly. Card payments are handled by our payment provider.',
          ],
        },
        {
          title: 'Your account',
          body: [
            'Keep your password private. You can delete your account at any time from the Profile tab. Deleting it removes your data from the app.',
            'We may change or stop parts of the service. If we change prices, bookings you have already paid for stay as agreed.',
          ],
        },
        {
          title: 'Contact',
          body: [`Questions or problems with a payment: ${supportEmail}`],
        },
      ]}
    />
  );
}
