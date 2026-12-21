import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.raw(
      'alter table shopping_item drop constraint if exists shopping_item_source_check',
    )
    this.schema.raw(
      "alter table shopping_item add constraint shopping_item_source_check check (source in ('manual', 'auto_expired', 'recipe', 'routine'))",
    )
  }

  async down() {
    this.schema.raw("update shopping_item set source = 'manual' where source = 'routine'")
    this.schema.raw(
      'alter table shopping_item drop constraint if exists shopping_item_source_check',
    )
    this.schema.raw(
      "alter table shopping_item add constraint shopping_item_source_check check (source in ('manual', 'auto_expired', 'recipe'))",
    )
  }
}
