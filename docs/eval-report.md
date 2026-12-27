# Evaluation Report — Dellivery NDR Rescue

- **Run date:** 2026-12-27T14:23:55.196Z
- **Frozen clock:** 2026-12-22T04:30:00.000Z (Tuesday 10:00 IST)
- **Total samples:** 300
- **Passed:** 300 / 300 (**100.00%**)
- **Fatal violations (wrote must_reject_pincode or wrote on no-write case):** 0
- **Estimated LLM cost per rescued shipment:** Rs 0.00 (deterministic path handled all 300 cases with 0 Gemini fallback calls; fallback cost is ~Rs 0.02–0.05/call when invoked)
- **Rescued in eval:** 183

## Results by Action
| Action | Passed | Total | Accuracy |
| :--- | ---: | ---: | ---: |
| address_update | 55 | 55 | 100.0% |
| close_politely | 20 | 20 | 100.0% |
| no_promise | 17 | 17 | 100.0% |
| no_reply | 21 | 21 | 100.0% |
| opt_out | 15 | 15 | 100.0% |
| prepaid | 31 | 31 | 100.0% |
| reattempt | 97 | 97 | 100.0% |
| redirect | 18 | 18 | 100.0% |
| rto | 26 | 26 | 100.0% |

## Results by Language
| Language | Passed | Total | Accuracy |
| :--- | ---: | ---: | ---: |
| en | 94 | 94 | 100.0% |
| hi | 69 | 69 | 100.0% |
| hinglish | 88 | 88 | 100.0% |
| ta | 49 | 49 | 100.0% |

## Failures
None (0 failures).
