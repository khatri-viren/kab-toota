# Morning report — mustache-scan-2

## Actions and totals

- Cases: 1; ready for review: 1
- Run: `mustache-scan-2`; execution SHA: `1ac808a370cc13992fd7fb932327a3c2ad37b343`
- Started: `2026-12-20T06:15:35.382Z`; ended: `2026-12-20T06:17:01.979Z`; elapsed: 86597 ms
- Cost: 0 microdollars
- Interruptions: 0
- Recommended action: review each case's uncertainty and next action below; human approval is required.

## Run identity and summary

- Schema version: 1
- Synthetic: No

## Cases

### mustache-indented-partial-lambda

- Verdict: identified
- Decision: ready_for_review
- Interval: good `17510f07d12ed3fb09866fec8226cf34cff90339` → bad `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`
- Culprit: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Parent: `1a244cbbd909a9d2c78f9f1a429e2f462c938fea`
- Candidates: `cadf571488967f7bdd8f22fd28037f855bfe9f41`
- Investigation time: 5866 ms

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

- Attempt 1; test `test-a1-3d2a848d429e4802` (SHA-256 `3d2a848d429e48022937e6ceb5caf87ad61515820af4e823712ff8cbc230887b`); implementation `impl-a1-4a724237dd1fa763` (SHA-256 `4a724237dd1fa7635b66da64fff4036aa56f57c03abad9ab47f0f3fe325a9ced`).

#### Checks

- Baseline: pass; Test before: fail; Test after: pass; Independent repro: pass; Suite: pass.

#### Target analysis and gate

- Target project: khatri-viren_kab-toota-mustache; analysis ID: `6aaed148-7c6f-4598-a7c5-ddc2e3aa28de`; base: `6c3608bfb9fa74684cd9e22f5bb4c097f87484ef`; candidate: `cc1bbc7549d8990736421609fe55e8bdbbf3d404`; patch digest: `a47b4035b4b77382dc0d6a36d34a16f6ace22fc1c00d61b56eb8542287b2cc32`; target gate: **pass**.

#### Evidence, risks and next action

- Evidence references: `1fd37c6624dc868c525139bd752df48fbf2f4b2621c6dfcf459f511575f0ed51`, `786fc35f3380b6056ea3ae3c9cb36c187e100da5884b73155e419f8f63e5c708`, `5a947589a2707dd2043c5394b11528d97e84c4acbbef6a1fee0be82e8e6c0712`, `180086a4454746da5639790e1e648fb69b4731ce664e468f95025f40c370f270`, `77718388a353041bed3888f5039dc7a3ab7f7b80d5f0d46af7915239fa7e5842`, `e166fc4f4ad54a1e9880c43d7e9dc1b8ad1fc83b4b29c09f6ce2ecc2c661f4ab`, `05d866e665bc8621fe8a12f1f39e23ef4a9553a2a7b65a4f5c72c5a9f17a9fe3`, `0e8973de9c739ddf9491f97c2a53696040d8dd055886612574d989d48240b566`, `b0887f6ce445491fae53663bc95688ce79949080d177020b28c74c6e4ee5507e`, `a07be585c641a0ff0a9eab6761db282bffbce516a6f2f962b7dcd2f129571314`, `9be371bfb6e187b20845db8f0eae8022d118084b9ef42d707b4b61ce088a24d0`, `ace8ac168c2a6e7d2fbf3a4af80f30e76526c41a237d60ab3bba2e6fdc5a5843`, `5024244bed3bf6b9fabdeb0a5646aed7c86f262ff8c9d23fd2266cfd7ba887fd`, `749bab77aba4f622ac836226b56062df2004cb648518f8a3367b7c7169726a52`, `ebac1d269156575deaf528e040ea4b802ac6dae80982d43276350e4496ab4c07`, `4a485956a6a98a6ab5af1ce95ab94d1962503350da894305bf3d9bac0903e0c4`, `7db93acfe9a23c9795100b17c13d6e9d02ae19ceae1c904cff1955449ef666b8`, `a151a855a72a25f7117cee214f2401d99fd62df686c4bdc17ea3b058d3616e02`, `1a823141e0f90ffee73921dddd2015a6c18fca2469b197ee379e8d3cc17d3021`, `fc32b486a8ed3581a181f7aea0fccdf89171b586421bc839e2000f38f0104168`, `19a0fedb9005e8ec61327904f504c9e27fa6ea48080013a09d799d9f7de0ac81`, `7e180964ff3e33088d6b71113c5e2b43ab0088c7c19dc77fcd24893d70b270ba`, `f4a15f7dd978f9fcde7c17f3d8e36fe699f69a43db0afafcb72238cec5c87904`, `0d7d9dccb18d16f1a4430c2a319de63b2f78068ae05bbb96498e68f88ffbd52b`, `test-a1-3d2a848d429e4802`, `impl-a1-4a724237dd1fa763`, `ff13cd4d97aa9284cb7a249cf0b35a1f5c8b99f53a13de12a745be64a4c8b0c9`, `7d7205c02a1314225068925b56ab30d56fc04c79804a32df5fddd4ff174af819`, `7868547b0e30628cbd60f61fad1ac9c7f1b7d2a68642a590eba097adebda82c7`, `d7af9ba3c940695b0f06a6e7fb57c248bdccfed2a3817636617988667d6adaa2`, `2e015aba1ff6f2732cc3f5387d76ab2119d0c57a754fdde2be80090c0b92da8f`, `ea4f8bcc1c460ef2342d8fcc29422e9ba3ea9f2970bbac25624ba14cba0c6a25`, `0d1d96350b59a8ac140f7dbbaefb7f4e6b203ab9c47ba58501173bbcaacabaf9`, `702c726421b7681d341d7c9f4258bfdf535647674cc363978227a6eff3b7ef63`, `6a005a5f31e5cc49a32dfa093045fde218872054fa484bba4a5ba50268a6fd1c`, `86cdb268af42a4c2dab0a4270a64c2e115e8fff2a002c8ceeb7757c4c2676c64`
- Risks: None recorded
- Next action: Review the implementation and regression test before merging.

## Gate distinction

The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.
