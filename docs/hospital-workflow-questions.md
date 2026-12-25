# Hospital workflow — open questions and current assumptions

These are decisions a hospital owner should confirm. Until then the software works as described in "Current behaviour".
Every item here can be changed later without losing data.

## IPD and beds

| # | Question | Current behaviour |
|---|----------|-------------------|
| 1 | How are bed days counted? | **Midnight census (IST).** A patient pays for a day if they are in a bed at 23:59:59 that day. The bed they are in at that moment decides the rate. A stay that starts and ends on the same day pays one day. The discharge day is not charged unless the patient crosses midnight. |
| 2 | Should transfers charge both beds on the transfer day? | No. Only the bed at midnight is charged. |
| 3 | Are nursing, doctor visit and oxygen charges per day? | Not automatic. Staff add them as charges on the encounter. Only bed charges post automatically (job `ipd.daily-charges`, 00:10 IST, safe to run many times). |
| 4 | Can a patient be discharged with dues? | Yes, with a written reason. The warning shows the unpaid amount after advance. The reason is in the audit log. |
| 5 | Can a patient be discharged with pending lab or radiology reports? | Yes, with a written reason. |
| 6 | What happens to the bed after discharge? | It moves to **Cleaning**. Staff mark it ready. It cannot take a patient until then. |
| 7 | Does discharge stop medicines? | Yes. Every active medicine order stops at the discharge time. |
| 8 | Who signs the discharge summary? | A user with `prescription.sign`. After signing it cannot be changed (database rule). It can be written before or after discharge. |
| 9 | Dose timing window? | A dose given more than 60 minutes early or late needs a reason. |
| 10 | Is a medicine dose deducted from pharmacy stock? | Not yet. IPD medicine issue from pharmacy is a separate pharmacy sale for now. Confirm if ward stock should be tracked. |
| 11 | Deposit / advance rules (minimum advance per ward)? | No minimum. The advance is optional at admission. |
| 12 | Insurance patients (cashless) | Handled in the insurance module: patient dues and insurer dues are separate. |

## Emergency, ICU and OT

| # | Question | Current behaviour |
|---|----------|-------------------|
| 13 | Triage scale | Five colour levels (Red, Orange, Yellow, Green, Blue). Confirm if you use a different scale. |
| 14 | Unknown patient naming | "Unknown Male/Female — ER-YYYY-NNNNN". When identified, the record is merged into the real patient without deleting any history. |
| 15 | MLC record | Once filed, it cannot be edited — only additions. |
| 16 | OT emergency override | A surgeon can start surgery with an incomplete checklist only with a written reason. It is shown in red on the record. |

Write your answers in a copy of this file and share it. Nothing in this list is a legal opinion.
