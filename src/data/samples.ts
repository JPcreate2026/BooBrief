// Fictional, synthetic transcripts. Any resemblance to real meetings is coincidental.
// "Speaker A/B/..." tags are mapped to session-only "Echo N" labels and then discarded.
export interface Sample {
  id: string;
  title: string;
  text: string;
}

export const SAMPLES: Sample[] = [
  {
    id: 'lantern',
    title: 'Project Lantern: Launch Sync (fictional)',
    text: `[00:00] Speaker A: Thanks for joining. Goal today: decide whether Lantern ships on the 14th.
[00:09] Speaker B: Core features are done. Two minor bugs remain in the onboarding flow.
[00:19] Speaker C: Docs are about 80% finished. I need two more days for the setup guide.
[00:31] Speaker D: Support wants a short FAQ ready before launch. I'll draft the support FAQ before the 15th.
[00:42] Speaker A: Fair. Can we move launch to the 17th and keep scope as is?
[00:51] Speaker B: The 17th works. I will fix both onboarding bugs by Friday.
[01:00] Speaker C: Good. I will finish the setup guide by Monday.
[01:08] Speaker A: Agreed. Launch moves to the 17th. We need to hold a go/no-go check by the 15th.`,
  },
  {
    id: 'budget',
    title: 'Event Budget Review (fictional)',
    text: `Speaker A: Let's review the Q3 event budget. Venue costs came in higher than expected.
Speaker B: The venue quote is over by about ten percent. That is a budget concern.
Speaker A: Can you get two alternative venue quotes by next week?
Speaker B: Sure.
Speaker C: We decided to keep catering as planned. The catering numbers look fine.
Speaker A: We should confirm headcount with the organizers by Friday.
Speaker C: Okay. I'll update the budget sheet by Thursday.
Speaker A: Thanks all.`,
  },
  {
    id: 'triage',
    title: 'Support Ticket Triage (fictional)',
    text: `[00:00] Speaker A: Let's go through the open tickets.
[00:10] Speaker B: Ticket one is a login issue.
It affects about five users.
[00:25] Speaker C: I'll investigate the login issue by tomorrow.
[00:34] Speaker A: We agreed to pause new feature work until it is fixed.
[00:45] Speaker B: Ticket two is a delayed export. It is low priority.
[00:55] Speaker A: Okay. Decision is to postpone ticket two to next sprint.
[01:03] Speaker C: Good.`,
  },
  {
    id: 'brainstorm',
    title: 'Newsletter Brainstorm (fictional, nothing decided)',
    text: `Speaker A: Today is open brainstorming for the newsletter redesign.
Speaker B: Maybe we could try a shorter format with more images.
Speaker C: I like images, but the layout might be hard on mobile.
Speaker A: Another idea is a monthly theme. I am not sure about it yet.
Speaker B: If I have time, I'll sketch a layout.
Speaker C: We might test two versions with a small group.
Speaker A: Good ideas. Let's regroup once we have more input.`,
  },
];

export const DEFAULT_SAMPLE_ID = SAMPLES[0].id;
