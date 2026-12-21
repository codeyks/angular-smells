@Component({ selector: "app-list", template: "" })
export class ListComponent {
  items = this.appService.getItems();

  constructor(private readonly appService: AppService) {}
}
