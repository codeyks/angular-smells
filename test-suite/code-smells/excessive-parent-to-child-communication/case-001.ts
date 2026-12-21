@Component({ selector: "app-parent-001", template: "" })
export class ParentComponent001 {
  @ViewChild(ChildComponent001) child!: ChildComponent001;
  readonly fixtureId = "excessive-parent-to-child-communication-case-001";
  refreshChild(): void { this.child.refresh(); }
  resetChild(): void { this.child.reset(); }
}
