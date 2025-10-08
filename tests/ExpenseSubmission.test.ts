import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_AMOUNT = 101;
const ERR_INVALID_DESCRIPTION = 102;
const ERR_INVALID_CATEGORY = 103;
const ERR_INVALID_TIMESTAMP = 104;
const ERR_EXPENSE_ALREADY_EXISTS = 105;
const ERR_EXPENSE_NOT_FOUND = 106;
const ERR_INVALID_ATTACHMENT = 109;
const ERR_MAX_EXPENSES_EXCEEDED = 110;
const ERR_INVALID_CURRENCY = 111;
const ERR_INVALID_RECIPIENT = 112;
const ERR_AUTHORITY_NOT_VERIFIED = 113;
const ERR_INVALID_UPDATE_PARAM = 114;
const ERR_INVALID_MIN_AMOUNT = 115;
const ERR_INVALID_MAX_AMOUNT = 116;
const ERR_EXPENSE_UPDATE_NOT_ALLOWED = 117;
const ERR_INVALID_LOCATION = 118;

interface Expense {
  submitter: string;
  amount: number;
  description: string;
  category: string;
  timestamp: number;
  status: number;
  attachment: Buffer | null;
  currency: string;
  recipient: string;
  location: string | null;
}

interface ExpenseUpdate {
  updateAmount: number;
  updateDescription: string;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ExpenseSubmissionMock {
  state: {
    nextExpenseId: number;
    maxExpenses: number;
    submissionFee: number;
    authorityContract: string | null;
    minAmount: number;
    maxAmount: number;
    expenses: Map<number, Expense>;
    expenseUpdates: Map<number, ExpenseUpdate>;
    expensesBySubmitter: Map<string, number[]>;
  } = {
    nextExpenseId: 0,
    maxExpenses: 10000,
    submissionFee: 500,
    authorityContract: null,
    minAmount: 1,
    maxAmount: 1000000,
    expenses: new Map(),
    expenseUpdates: new Map(),
    expensesBySubmitter: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  constructor() {
    this.reset();
  }
  reset() {
    this.state = {
      nextExpenseId: 0,
      maxExpenses: 10000,
      submissionFee: 500,
      authorityContract: null,
      minAmount: 1,
      maxAmount: 1000000,
      expenses: new Map(),
      expenseUpdates: new Map(),
      expensesBySubmitter: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
  }
  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }
  setSubmissionFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.submissionFee = newFee;
    return { ok: true, value: true };
  }
  setMinAmount(newMin: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newMin <= 0) return { ok: false, value: false };
    this.state.minAmount = newMin;
    return { ok: true, value: true };
  }
  setMaxAmount(newMax: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newMax <= this.state.minAmount) return { ok: false, value: false };
    this.state.maxAmount = newMax;
    return { ok: true, value: true };
  }
  submitExpense(
    amount: number,
    description: string,
    category: string,
    expenseTimestamp: number,
    attachment: Buffer | null,
    currency: string,
    recipient: string,
    location: string | null
  ): Result<number> {
    if (this.state.nextExpenseId >= this.state.maxExpenses) return { ok: false, value: ERR_MAX_EXPENSES_EXCEEDED };
    if (amount < this.state.minAmount || amount > this.state.maxAmount) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (!description || description.length > 256) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (!["medical", "caregiving", "therapy", "misc"].includes(category)) return { ok: false, value: ERR_INVALID_CATEGORY };
    if (expenseTimestamp > this.blockHeight) return { ok: false, value: ERR_INVALID_TIMESTAMP };
    if (attachment && attachment.length > 1024) return { ok: false, value: ERR_INVALID_ATTACHMENT };
    if (!["STX", "USD", "BTC"].includes(currency)) return { ok: false, value: ERR_INVALID_CURRENCY };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    if (location && (location.length === 0 || location.length > 100)) return { ok: false, value: ERR_INVALID_LOCATION };
    if (this.state.expenses.has(this.state.nextExpenseId)) return { ok: false, value: ERR_EXPENSE_ALREADY_EXISTS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.stxTransfers.push({ amount: this.state.submissionFee, from: this.caller, to: this.state.authorityContract });
    const id = this.state.nextExpenseId;
    const expense: Expense = {
      submitter: this.caller,
      amount,
      description,
      category,
      timestamp: this.blockHeight,
      status: 0,
      attachment,
      currency,
      recipient,
      location,
    };
    this.state.expenses.set(id, expense);
    const currentList = this.state.expensesBySubmitter.get(this.caller) || [];
    currentList.push(id);
    if (currentList.length > 100) currentList.shift();
    this.state.expensesBySubmitter.set(this.caller, currentList);
    this.state.nextExpenseId++;
    return { ok: true, value: id };
  }
  getExpense(id: number): Expense | null {
    return this.state.expenses.get(id) || null;
  }
  updateExpense(id: number, updateAmount: number, updateDescription: string): Result<boolean> {
    const expense = this.state.expenses.get(id);
    if (!expense) return { ok: false, value: false };
    if (expense.submitter !== this.caller) return { ok: false, value: false };
    if (expense.status !== 0) return { ok: false, value: false };
    if (updateAmount < this.state.minAmount || updateAmount > this.state.maxAmount) return { ok: false, value: false };
    if (!updateDescription || updateDescription.length > 256) return { ok: false, value: false };
    const updated: Expense = {
      ...expense,
      amount: updateAmount,
      description: updateDescription,
      timestamp: this.blockHeight,
    };
    this.state.expenses.set(id, updated);
    this.state.expenseUpdates.set(id, {
      updateAmount,
      updateDescription,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }
  getExpenseCount(): Result<number> {
    return { ok: true, value: this.state.nextExpenseId };
  }
}

describe("ExpenseSubmission", () => {
  let contract: ExpenseSubmissionMock;
  beforeEach(() => {
    contract = new ExpenseSubmissionMock();
    contract.reset();
  });
  it("submits an expense successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const expense = contract.getExpense(0);
    expect(expense?.amount).toBe(100);
    expect(expense?.description).toBe("Doctor visit");
    expect(expense?.category).toBe("medical");
    expect(expense?.currency).toBe("STX");
    expect(expense?.recipient).toBe("ST3RECIP");
    expect(expense?.location).toBe("Clinic A");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });
  it("rejects submission without authority contract", () => {
    const result = contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });
  it("rejects invalid amount", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.submitExpense(
      0,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AMOUNT);
  });
  it("rejects invalid description", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.submitExpense(
      100,
      "",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DESCRIPTION);
  });
  it("rejects invalid category", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.submitExpense(
      100,
      "Doctor visit",
      "invalid",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CATEGORY);
  });
  it("updates an expense successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    const result = contract.updateExpense(0, 150, "Updated visit");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const expense = contract.getExpense(0);
    expect(expense?.amount).toBe(150);
    expect(expense?.description).toBe("Updated visit");
    const update = contract.state.expenseUpdates.get(0);
    expect(update?.updateAmount).toBe(150);
    expect(update?.updateDescription).toBe("Updated visit");
    expect(update?.updater).toBe("ST1TEST");
  });
  it("rejects update for non-existent expense", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.updateExpense(99, 150, "Updated visit");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
  it("rejects update by non-submitter", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    contract.caller = "ST4FAKE";
    const result = contract.updateExpense(0, 150, "Updated visit");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
  it("sets submission fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setSubmissionFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.submissionFee).toBe(1000);
    contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    expect(contract.stxTransfers).toEqual([{ amount: 1000, from: "ST1TEST", to: "ST2TEST" }]);
  });
  it("rejects submission fee change without authority", () => {
    const result = contract.setSubmissionFee(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
  it("returns correct expense count", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    contract.submitExpense(
      200,
      "Therapy session",
      "therapy",
      0,
      null,
      "USD",
      "ST4RECIP",
      "Center B"
    );
    const result = contract.getExpenseCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });
  it("rejects submission with max expenses exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxExpenses = 1;
    contract.submitExpense(
      100,
      "Doctor visit",
      "medical",
      0,
      null,
      "STX",
      "ST3RECIP",
      "Clinic A"
    );
    const result = contract.submitExpense(
      200,
      "Therapy session",
      "therapy",
      0,
      null,
      "USD",
      "ST4RECIP",
      "Center B"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_EXPENSES_EXCEEDED);
  });
  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });
  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
  it("parses expense parameters with Clarity types", () => {
    const desc = stringAsciiCV("Doctor visit");
    const amount = uintCV(100);
    expect(desc.value).toBe("Doctor visit");
    expect(amount.value).toEqual(BigInt(100));
  });
});