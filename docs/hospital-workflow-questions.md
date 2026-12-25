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
| 16 | OT emergency override | Only a surgery marked **Emergency**, started by a user with `ot.emergency-override`, may start with an incomplete sign-in/time-out checklist, and only with a written reason. It is shown in red on the record and in the audit log. |
| 17 | Missing OT consent | A warning. Only a user with `ot.emergency-override` can continue, with a reason. Everyone else is blocked. |
| 18 | OT consent wording | A draft text is in settings (`ot.consent`, version `draft-1`). Each recorded consent stores the text version. The hospital must replace the draft with its reviewed wording. |
| 19 | OT consumables and stock | Consumables are billed as OT charges on the encounter. They are **not** deducted from pharmacy stock yet. Confirm if OT store stock must be tracked. |
| 20 | Emergency charges | No automatic emergency fee. Staff add charges (procedures, medicines) to the emergency encounter. Confirm if a fixed ER registration fee is needed. |
| 21 | Same patient in two surgeries at once | Not blocked (room, surgeon and anaesthetist are). Confirm if needed. |
| 22 | Monitoring frequency | No fixed interval. Confirm if ICU entries are required hourly, with an alert when overdue. |
| 23 | Emergency patient admitted from ER | The ER case closes as "Admitted" and a new IPD admission opens on the chosen bed. ER charges stay on the ER encounter (separate bill). Confirm if they should move to the IPD bill. |

## Insurance / TPA

| # | Question | Current behaviour |
|---|----------|-------------------|
| 24 | Which date must the policy cover? | The admission date for admitted patients; the visit date for OPD bills. |
| 25 | How is the patient's share calculated? | Bill due minus what the insurer is still expected to pay (approved amount, or the claimed amount while undecided). The patient cannot pay the insurer's share at the counter (it can only be kept as advance). |
| 26 | Shortfall after settlement | Claimed minus (received + TDS) is recorded as "disallowed" and automatically becomes the patient's due. |
| 27 | TDS deducted by the insurer | Counted as paid on the bill (the hospital claims it from the tax department). Confirm with your accountant. |
| 28 | Documents needed | Each insurer has its own list. The final bill is always needed; the signed discharge summary is needed for admissions. Documents are uploaded on the patient page and linked to the claim. |
| 29 | Package rates / co-pay / room-rent limits | Not calculated automatically. Staff enter the claim amount. Confirm if package or co-pay rules must be built. |
| 30 | Refunds on insured bills | A patient can be refunded only what the patient paid, never the insurer's money. |

## Hospital services

| # | Question | Current behaviour |
|---|----------|-------------------|
| 31 | Blood issue rules | Blocked: expired unit, crossmatch not compatible, unit not in stock. Warning (with reason): patient's recorded blood group differs from the unit. The software does not decide compatibility; the blood bank records it. |
| 32 | Blood donors and testing | Only units and issue are recorded. Donor registration and screening tests are not built. Confirm if needed. |
| 33 | Ambulance billing | A charge (if entered) is added when the trip is completed and a patient is linked. One vehicle can be on one trip at a time. |
| 34 | Diet | One running diet order per admitted patient; the kitchen list shows the current order by bed. No meal-by-meal tracking. |
| 35 | Equipment service alerts | A daily job (06:30 IST) marks equipment "due soon" 7 days before the date and "overdue" after it. Confirm the window and who should be told. |

Write your answers in a copy of this file and share it. Nothing in this list is a legal opinion.
