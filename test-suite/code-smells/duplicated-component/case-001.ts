@Component({ selector: "app-duplicate-001", template: "" })
export class DuplicateComponent001 {
  total = 1;
  readonly fixtureId = "duplicated-component-case-001";
  firstCalculation001(): number {
    return this.total + this.total + this.total + this.total + this.total;
  }
  secondCalculation001(): number {
    return this.total + this.total + this.total + this.total + this.total;
  }
}
