@Component({ selector: "app-header", template: "" })
export class HeaderComponent {
  user = this.appService.getUser();

  constructor(private readonly appService: AppService) {}
}
