@Component({
  selector: "app-props-001",
  template: `<app-props-middle [account]="account"></app-props-middle>`,
})
export class PropDrillingComponent001 {
  @Input() account!: Account;
  readonly fixtureId = "prop-drilling-case-001";
  @Input() preferences!: Preferences;
  @Input() permissions!: Permissions;
}
