@Component({
  selector: "app-props-middle",
  template: `<app-props-leaf [account]="account"></app-props-leaf>`,
})
export class PropDrillingMiddleComponent {
  @Input() account!: Account;
}
