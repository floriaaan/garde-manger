import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'recipe'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('servings').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('servings')
    })
  }
}
