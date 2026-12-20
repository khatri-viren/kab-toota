# Morning report — time21-mustache-02

## Actions and totals

- Cases: 1; ready for review: 0
- Run: `time21-mustache-02`; execution SHA: `b366034ddc57a35a89537ac8525233af05f1820c`
- Started: `2026-12-20T16:26:37.544Z`; ended: `2026-12-20T16:27:27.964Z`; elapsed: 50420 ms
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
- Investigation time: 6631 ms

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

- Evidence references: `239a2bf1beafe08f4feba1dabce83e1f1b14e5a003ee363fff100eaf81aa9bbf`, `81e2b74ff2575dc801f5d95918b57d093e4622f8b56e8cf6add582086f2e2f44`, `cb67a726e62829108034a9f8d6b039e0ce7257675840361acc0a658b38e65310`, `dbf428d0eedbd4a0c01985ae76f1e4fe52eed9d5e66cf45b508b29d1e49a7f00`, `d1d02d235756eff8624643bc5487a3e060cdde12a30119cb571efe7780c2b156`, `a311ea08e485e2e9060d9ac6c5b361c567ff1e24ef7b3cee4bf9d323778c1663`, `f5318cc5a0635da23420aa19c036747d61c75f83acd5f62c29970d23b3430e61`, `db73b361306602d87ee8e64cff4829d8d5fe8782a0714e807ca897b4082d4378`, `f4b0f4db2cf229ca2cadd5526df739437057c5275b38eae78b0cd9085231c1db`, `d0696821bcef0499bbc8c383de524f1871968ec33f17b876645e9694bc08c72a`, `2e092436bf4a9a8a1c4c4f3e9c28e00a200bd6770a55665f1a3a6c8567a4d1e9`, `19102e5744ab9aa587f0ea34cac8a186b3c28588c731dec98ef6d9e0ff471011`, `3e8761a14c32ceeb83662af7999b93da96a16ee5d716be279f820fb22f690d3f`, `54085bd0c4f75ef4115c302cff5d08147d61c4321ce53ca61508e7c81dd1f207`, `d6ee7479c4d39045cb895b9eaf4a200d1d80a7665bf9ef488841ef8f990731b2`, `4b5c62efd7d1d5253f87855eb8817e1fd109ed0b8dd9d8b044ec27ade07fe443`, `9b4432a0c587c0c47dc5fdbf19fa69d095f6365830a9300edc0e49a5015cf193`, `45d0142fdca0f5e036bde3c2dcbbc5ae2abd8e62656c1bbcf14453c74aba1e4a`, `a395b33007c76095c7b79ed2e51fa5fb13c6f1b2a3cbd782fc79de90597e4b00`, `1a68c14cb3ffcd150dd7046a5887f95eb573b7e2811fc85d05c1987c8cac8d82`, `87b80e6701c3ff7045d2db09b80dc041cb3d864e54acd49976d9d84a3e49570a`, `ffeb6198ea507c8b878c76d3c4b22bab8d305da3f4a3a013e180fadc6b88f0a3`, `64d19123770474e3d49e76d1467b3e66817871261a516dfa505e6ef873c99556`, `20cba7c0e8a6e84d78f5e9eec683b74ed372135f9b53e72eb7616d0543dafafd`
- Risks: invalid_proposal; usage_unresolved
- Next action: Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
