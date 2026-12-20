# Morning report — mustache-model-repair-1

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `mustache-model-repair-1`; execution SHA: `fcf094f6e95f0f070573bad28e21dff565ed1209`
- Started: `2026-12-20T05:39:26.342Z`; ended: `2026-12-20T05:40:37.428Z`; elapsed: 71086 ms
- Cost: Unknown (not reported)
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: not_attempted
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 7240 ms

#### Probe results

- `17510f07d12ed3fb09866fec8226cf34cff90339` — **good**
- `17510f07d12ed3fb09866fec8226cf34cff90339` — **good**
- `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef` — **bad**
- `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef` — **bad**
- `11ac71ae426e76a844cdebc1e162f9788e1a680e` — **good**
- `cadf571488967f7bdd8f22fd28037f855bfe9f41` — **bad**
- `d0290c4c7c562c0c498bc5b73c3f180cc83e95bd` — **good**
- `1a244cbbd909a9d2c78f9f1a429e2f462c938fea` — **good**
- `cadf571488967f7bdd8f22fd28037f855bfe9f41` — **bad**
- `1a244cbbd909a9d2c78f9f1a429e2f462c938fea` — **good**
- `1c4187ab31396c1c1695fb957651e315b6a41873` — **bad**
- `fc8eb5dfe627dab8aba0677a59b3a24d8c6133ea` — **bad**

#### Patch references

No patch references recorded.

#### Checks

No check results recorded.

#### Target analysis and gate

No target analysis recorded.

#### Evidence, risks and next action

- Evidence references: `28bf4b0befc8846b21ceabae19f8a6163dbb916aecde3387c429f43e9ba32d75`, `32c15b4714d03a147684044f3e11b7365d1d59dc8555741c5cd6939b52e61764`, `5c8e735534b466f0abbc50075b72354f787d9fa0bc5ae1bf132cdcae81e4c17e`, `ce749ba8159aab6f34b543cfa38bead0b1b6eca58e80a7f4a138dba80a28ec0b`, `253cb7b7ab428db835a6e732f4461e565be7aa4c176cf6db5bcc1f003591c92c`, `c0595488d91573d0f3bfa967e9687ef3a56d73f04f410eb5b5413ec37f7a8db3`, `409d78af681098d4ffc25342ec9cc1631bf6e9590eb396f2647f139e8e054555`, `b1a4bb0bb92ff93272f2f5a66bec6bd8f321a76676ff98278b05d2c1df087519`, `a48eb34c1094e43a7c293da2427b36afc0d948ad16c31549ee47e07ac6ecd5e3`, `3629e0ee804922e674414de370ef6404181d732117b6f7d2e87d5d7de66432a6`, `07f11deb03e633879c599ed4549f3fe4263bda7e5372e19c2d847fb66c7c39a9`, `008739538b78b48cbfa000a6f0dbcb4ba3b5d331bfc8028514cc6392c45008d2`, `d677376e1087c8d88ca4bd16cff8f64b788ceeba82f59c6fcf683e5fe203a514`, `29029f04e94eb3f8f0ce8e7fea8b13f835b955b625b2fea9821b0853a1bfcde5`, `c928dd5e2dcbb5a951b68cc5baf9f2a49bab07f5f5b1c7bc670875e20ee52c0d`, `979f6c78329daf7cf105fd30d73958475ad1dc264905f5a6b4d16e5fc47bfd49`, `ae9acad9a8b90668b402122f84c65f38439ec10bc348630a4348985f8fd7de03`, `70ffa224767be43234f5f0f1ce33a022ed985b0eecf73c5946922bb4eb02fcd4`, `caef410b24987b7de8c6b26af8dcd5f7e16a6c91859c096c77eeebd261b70ad1`, `5cdb603c805a5f967753e43ae4f7c4c8039e0aa9d5f7fb0833d10073953e9a31`, `34737e1ecd452b44a962420729b8b11f4c52908b4ef785dcd9579572e0299667`, `a661aede2b43b863ed24cf8727543787e71dd92c1bbfbf93eaf26bf40c1bf275`, `57489ad777e62ce89239b15669a812cb17034ef3ffc790b895bb29f646037a7c`, `cfb188a37cfcd056f2b8107c34413e3cdd6e67ec8decb454128d31968fe63917`
- Risks: usage_unresolved
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
