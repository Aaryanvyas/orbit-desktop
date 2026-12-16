# Orbit Desktop demo: Six birds too many

**80 seconds · landscape · shot list and narration**

Record a disposable Windows profile with a local model. Use a committed sample project called **Coastal field study**: three observations (2, 4, 6), a replayed copy of the last record with the same observation ID, and a test expecting 12. Pair an Android demo profile and share only this project before recording. Keep codes, account details, personal paths and notifications off screen. Cut out long waits. Show every approval.

| Time | Picture | Voiceover |
| --- | --- | --- |
| 00:00–00:08 | Start on the failing test: expected 12, received 18. Cut to the three observation cards. | Two, four, six. That’s twelve. So why is our field report counting eighteen birds? |
| 00:08–00:18 | In Orbit Desktop, ask for a short Python sum. Hold on the [table and code](screenshots/showcase/chat.png). | A quick check in chat confirms the arithmetic. Now I want to know what the importer actually counted. |
| 00:18–00:32 | **Task fleet → New task → Choose folder**. Check **Work in a separate copy**. Leave **Ask me first** selected. Show the goal “Trace the extra six. Propose a regression test and a fix.” Start the task. | Fleet gets a separate copy of the project. It starts at the last commit, so the notes I’m editing stay out of this investigation. |
| 00:32–00:43 | While the task is working, use **Add guidance** on the paired phone, out of frame. On the PC, show “Keep distinct sightings with the same count.” in the task card. | A count of six could be perfectly valid twice. From my phone I can add that constraint for the next turn. |
| 00:43–00:56 | Show the duplicate observation ID in the sample input. Cut to the proposed change in the approval card. | There it is. The last upload arrived twice. The fix needs to check the observation ID, not throw out every repeated number. |
| 00:56–01:10 | Read the proposal and its test for two different IDs with equal counts. Show each approval, including the test command. Cut to the real test output. | Before I approve, I want both cases covered. A repeated upload should count once. Two different sightings should both survive. Let’s run the tests. |
| 01:10–01:20 | Match the opening shot to the passing test. Show the edited notes still open in the original folder. End on “Orbit Desktop · Windows”. | Twelve birds. Both checks pass. My notes are right where I left them, and the fix is on its own branch. |

Record the closing shot only after both checks pass in the sample. Keep the branch separate from the original project throughout.
