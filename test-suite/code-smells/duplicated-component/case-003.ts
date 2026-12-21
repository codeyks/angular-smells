@Component({
  selector: "app-duplicate-003",
  template: `<section>{{ title }}</section>`,
})
export class DuplicateComponent003 {
  title = "second";

  loadTitle() {
    return this.title.trim();
  }

  clearTitle() {
    this.title = "";
  }
}
