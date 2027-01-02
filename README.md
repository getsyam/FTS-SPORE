LOL fair. Let's make it an actual README that explains the tracker, how the data works and what everything means, but still has some Spore humour.

# 🍄 FANTASIAMS SPORE GUILD

### The unofficial Spore Guild Tracker

Welcome to the Spore Guild Tracker, a community project built to keep track of our guild's progress, activity and general MapleStory addiction.

**Live tracker:** [https://getsyam.github.io/FTS-SPORE/](https://getsyam.github.io/FTS-SPORE/)

**Made by Kyro. Maintained with questionable amounts of free time.**

---

## 📊 Features

### Guild Rankings

A live overview of Spore's roster, showing each character's:

- Guild ranking and global ranking
- Character name and job
- Current level
- EXP gained within the selected period
- Fame
- Quests completed
- Monster cards collected
- Activity status
- FantasiaStats profile link

Rankings can be sorted by their respective columns, making it easy to see who's progressing, who's climbing and who's apparently on permanent vacation.

### EXP Tracking

Track experience gained across different time periods:

- 12 hours
- 24 hours
- 7 days
- 30 days
- All time

EXP gains are calculated from recorded player history snapshots. The figures may differ slightly from other trackers depending on their snapshot timing.

### Top EXP Gains

A leaderboard highlighting the top 10 EXP gainers across each job tier:

- First Job
- Second Job
- Third Job
- Fourth Job

Because apparently we needed another way to compare ourselves.

### Activity Status

Activity is determined using recorded character progression, not simply changes in ranking.

| Status         | Meaning                                                        |
| -------------- | -------------------------------------------------------------- |
| 🟢 Active      | Activity within the last 7 days                                |
| 🟡 Semi Active | Last activity 8–29 days ago                                    |
| 🔴 Inactive    | No recorded activity for 30 days or more                       |
| ⚫ Removed      | Previously tracked, but no longer appears in official rankings |
| ⚪ No Data      | Insufficient history to determine activity                     |

**Note:** REMOVED does not automatically mean banned. It only means the character is no longer appearing in the official rankings. There can be multiple reasons for this.

A failed data update should not cause everyone to suddenly become REMOVED. The tracker checks for a successful rankings fetch first.

---

## 👥 Roster & Alt Accounts

Characters are tracked individually, including alternate accounts belonging to guild members.

For linked accounts:

- Main characters display their linked alts.
- Alt characters display their associated main.
- Each character remains independently ranked.
- Guild alts remain included in guild member counts and EXP rankings.
- External alts can be recorded as relationships without being added to the guild roster.

In other words, having five characters doesn't mean you get to hide four of them.

---

## 🔄 Data & Updates

The tracker uses two main sources:

**Official Fantasia Rankings**

- Supplies the current ranking information.
- Used to identify characters currently appearing in the rankings.

**FantasiaStats**

- Supplies historical player progression.
- Used to calculate EXP gains and activity.
- Provides individual player profile links.

### Automatic Updates

The data collection workflow runs twice daily:

- 8:00 AM Singapore Time
- 8:00 PM Singapore Time

The dashboard displays a countdown to the next scheduled update.

Historical records are retained so that progression can be compared across different periods.

---

## ⚠️ A Few Things to Know

- Data is only as accurate as the latest successful collection.
- New characters may need time to build up enough history for activity tracking.
- EXP figures depend on available historical snapshots.
- A character disappearing from official rankings does not necessarily mean they were banned.
- Rankings are for fun. Please do not start a guild civil war over them.

If your EXP gain is higher than someone else's, congratulations. If it isn't, there's always tomorrow.

---

## 🛠️ Credits

**Project:** Spore Guild Tracker
**Data sourced from:** Fantasia Rankings & FantasiaStats.win

Built for the Spore Guild @ Fantasia.MS

**MADE BY KYRO 🍄**

*May your EXP be high and your deaths be low.*
