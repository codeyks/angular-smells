@Component({
  selector: "app-duplicate-002",
  template: `<section>{{ title }}</section>`,
})
export class DuplicateComponent002 {
  title = "first";

  loadTitle() {
    return this.title.trim();
  }

  clearTitle() {
    this.title = "";
  }
}
