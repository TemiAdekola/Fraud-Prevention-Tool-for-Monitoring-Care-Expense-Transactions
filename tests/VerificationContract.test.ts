import { describe, it, expect, beforeEach } from "vitest";

// Minimal Clarity value helpers
const uint = (n: number | bigint) => ({ type: "uint", value: BigInt(n) });
const bool = (b: boolean) => ({ type: "bool", value: b });
const principal = (p: string) => ({ type: "principal", value: p });
const some = (v: any) => ({ type: "some", value: v });
const none = { type: "none" };
const ascii = (s: string) => ({ type: "string-ascii", value: s });
const buff = (hex: string) => ({ type: "buff", value: Buffer.from(hex, "hex") });

type ClarityValue = any;

interface Receipt {
  result: { ok: boolean; value: ClarityValue } | { err: bigint };
}

class MockChain {
  blockHeight = 1000;
  maps = new Map<string, Map<any, any>>();
  vars = new Map<string, any>();
  contracts = new Map<string, (chain: MockChain, args: ClarityValue[], sender: string) => Receipt | ClarityValue>();

  callPublicFn(contract: string, fn: string, args: ClarityValue[], sender: string): Receipt {
    const key = `${contract}.${fn}`;
    const impl = this.contracts.get(key);
    if (!impl) throw new Error(`Missing mock implementation for ${key}`);
    return impl(this, args, sender) as Receipt;
  }

  callReadOnlyFn(contract: string, fn: string, args: ClarityValue[]): ClarityValue {
    const key = `${contract}.${fn}`;
    const impl = this.contracts.get(key);
    if (!impl) throw new Error(`Missing read-only mock for ${key}`);
    return impl(this, args, "");
  }

  mineBlocks(n: number) {
    this.blockHeight += n;
  }
}

const chain = new MockChain();

const accounts = {
  deployer: "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM",
  verifier1: "ST2CY5C5R3X7J8V5NEBV5K0JHF6J2E3M9KQ1P2N3",
  verifier2: "ST2NEBV5K0JHF6J2E3M9KQ1P2N3ST1SJ3DTE5DN7",
  patient: "ST3NBRSFKX28QQYQ1JTV1N3M4T7GWTZ8X4T9NBZQK",
};

function deployVerificationContract() {
  // Initialize state
  chain.vars.set("verification-contract.expense-nonce", uint(0));
  chain.maps.set("verification-contract.expenses", new Map());
  chain.maps.set("verification-contract.verifiers", new Map());
  chain.maps.set("verification-contract.verifier-stats", new Map());

  // register-verifier
  chain.contracts.set("verification-contract.register-verifier", (c, args, sender) => {
    if (sender !== accounts.deployer) return { result: { err: 100n } };
    c.maps.get("verification-contract.verifiers")!.set(args[0].value, true);
    return { result: { ok: true, value: bool(true) } };
  });

  // submit-expense
  chain.contracts.set("verification-contract.submit-expense", (c, args, sender) => {
    const amount = args[0].value;
    const evidence = args[2].value;
    if (amount === 0n) return { result: { err: 102n } };
    if (evidence.length < 20) return { result: { err: 108n } };

    const id = c.vars.get("verification-contract.expense-nonce").value;
    c.maps.get("verification-contract.expenses")!.set(id, {
      submitter: sender,
      amount,
      description: args[1].value,
      "evidence-hash": evidence,
      "submitted-at": uint(c.blockHeight),
      status: uint(0),
      "verified-by": none,
      "verified-at": none,
      "dispute-id": none,
      "dispute-reason": none,
      "dispute-opened-at": none,
      "finalized-at": none,
    });
    c.vars.set("verification-contract.expense-nonce", uint(id + 1n));
    return { result: { ok: true, value: uint(id) } };
  });

  // verify-expense
  chain.contracts.set("verification-contract.verify-expense", (c, args, sender) => {
    const id = args[0].value;
    const approved = args[1].value;
    const expense = c.maps.get("verification-contract.expenses")!.get(id);
    if (!expense) return { result: { err: 101n } };
    if (!c.maps.get("verification-contract.verifiers")!.has(sender)) return { result: { err: 105n } };
    if (expense.status.value !== 0n) return { result: { err: 103n } };

    expense.status = uint(approved ? 1 : 2);
    expense["verified-by"] = some(principal(sender));
    expense["verified-at"] = some(uint(c.blockHeight));

    const statsMap = c.maps.get("verification-contract.verifier-stats")!;
    const stats = statsMap.get(sender) || { approved: 0n, rejected: 0n, disputed: 0n };
    if (approved) stats.approved += 1n;
    else stats.rejected += 1n;
    statsMap.set(sender, stats);

    return { result: { ok: true, value: bool(true) } };
  });

  // open-dispute
  chain.contracts.set("verification-contract.open-dispute", (c, args, sender) => {
    const id = args[0].value;
    const expense = c.maps.get("verification-contract.expenses")!.get(id);
    if (!expense) return { result: { err: 101n } };
    const isAuthorized = sender === expense.submitter || c.maps.get("verification-contract.verifiers")!.has(sender);
    if (!isAuthorized) return { result: { err: 100n } };
    if (expense.status.value !== 1n) return { result: { err: 104n } };
    if (expense["dispute-id"] !== none) return { result: { err: 107n } };

    const verifiedAt = expense["verified-at"].value.value;
    if (c.blockHeight - Number(verifiedAt) > 144) return { result: { err: 106n } };

    expense.status = uint(3);
    expense["dispute-id"] = some(uint(c.blockHeight));
    expense["dispute-reason"] = some(args[1]);
    expense["dispute-opened-at"] = some(uint(c.blockHeight));
    return { result: { ok: true, value: bool(true) } };
  });

  // resolve-dispute
  chain.contracts.set("verification-contract.resolve-dispute", (c, args, sender) => {
    const id = args[0].value;
    const approved = args[1].value;
    const expense = c.maps.get("verification-contract.expenses")!.get(id);
    if (!expense) return { result: { err: 101n } };
    if (!c.maps.get("verification-contract.verifiers")!.has(sender)) return { result: { err: 105n } };
    if (expense.status.value !== 3n) return { result: { err: 104n } };

    expense.status = uint(approved ? 1 : 2);
    expense["verified-by"] = some(principal(sender));
    expense["verified-at"] = some(uint(c.blockHeight));
    expense["finalized-at"] = some(uint(c.blockHeight));
    return { result: { ok: true, value: bool(true) } };
  });

  // get-expense (read-only)
  chain.contracts.set("verification-contract.get-expense", (c, args) => {
    const expense = c.maps.get("verification-contract.expenses")!.get(args[0].value);
    return expense ? some({ ...expense }) : none;
  });
}

describe("VerificationContract – Full Security & Flow Tests", () => {
  beforeEach(() => {
    chain.blockHeight = 1000;
    chain.maps.clear();
    chain.vars.clear();
    chain.contracts.clear();
    deployVerificationContract();
  });

  it("deploys and registers verifiers", () => {
    const r = chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier1)], accounts.deployer);
    expect(r.result.ok).toBe(true);
  });

  it("submits expense successfully", () => {
    const receipt = chain.callPublicFn(
      "verification-contract",
      "submit-expense",
      [uint(7500000), ascii("Physical therapy"), buff("a".repeat(64))],
      accounts.patient
    );
    expect(receipt.result.ok).toBe(true);
    expect(receipt.result.value.value).toBe(0n);
  });

  it("verifier can approve and stats increase", () => {
    chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier1)], accounts.deployer);
    chain.callPublicFn("verification-contract", "submit-expense", [uint(5000000), ascii("Valid"), buff("b".repeat(64))], accounts.patient);
    chain.callPublicFn("verification-contract", "verify-expense", [uint(0), bool(true), ascii("")], accounts.verifier1);

    const stats = chain.maps.get("verification-contract.verifier-stats")!.get(accounts.verifier1);
    expect(stats.approved).toBe(1n);
  });

  it("disallows non-verifier verification", () => {
    chain.callPublicFn("verification-contract", "submit-expense", [uint(3000000), ascii("Test"), buff("c".repeat(64))], accounts.patient);
    const verify = chain.callPublicFn("verification-contract", "verify-expense", [uint(0), bool(true), ascii("")], accounts.patient);
    expect(verify.result.err).toBe(105n);
  });

  it("enforces dispute window (144 blocks)", () => {
    chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier1)], accounts.deployer);
    chain.callPublicFn("verification-contract", "submit-expense", [uint(10000000), ascii("Disputable"), buff("d".repeat(64))], accounts.patient);
    chain.callPublicFn("verification-contract", "verify-expense", [uint(0), bool(true), ascii("")], accounts.verifier1);

    chain.mineBlocks(145);

    const dispute = chain.callPublicFn("verification-contract", "open-dispute", [uint(0), ascii("Too late")], accounts.patient);
    expect(dispute.result.err).toBe(106n);
  });

  it("full dispute lifecycle works correctly", () => {
    chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier1)], accounts.deployer);
    chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier2)], accounts.deployer);

    chain.callPublicFn("verification-contract", "submit-expense", [uint(15000000), ascii("Contested"), buff("e".repeat(64))], accounts.patient);
    chain.callPublicFn("verification-contract", "verify-expense", [uint(0), bool(true), ascii("")], accounts.verifier1);

    const dispute = chain.callPublicFn("verification-contract", "open-dispute", [uint(0), ascii("Overbilled")], accounts.patient);
    expect(dispute.result.ok).toBe(true);

    const resolve = chain.callPublicFn("verification-contract", "resolve-dispute", [uint(0), bool(false)], accounts.verifier2);
    expect(resolve.result.ok).toBe(true);

    const final = chain.callReadOnlyFn("verification-contract", "get-expense", [uint(0)]);
    const data = final.value;
    expect(data.status.value).toBe(2n);
    expect(data["finalized-at"].value.value).toBeGreaterThan(0n);
  });

  it("prevents double verification", () => {
    chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier1)], accounts.deployer);
    chain.callPublicFn("verification-contract", "register-verifier", [principal(accounts.verifier2)], accounts.deployer);

    chain.callPublicFn("verification-contract", "submit-expense", [uint(8000000), ascii("Double"), buff("f".repeat(64))], accounts.patient);
    chain.callPublicFn("verification-contract", "verify-expense", [uint(0), bool(true), ascii("")], accounts.verifier1);

    const second = chain.callPublicFn("verification-contract", "verify-expense", [uint(0), bool(false), ascii("")], accounts.verifier2);
    expect(second.result.err).toBe(103n);
  });
});