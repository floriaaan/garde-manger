import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('shopping_routine_preference', (table) => {
      table
        .text('household_id')
        .notNullable()
        .references('id')
        .inTable('household')
        .onDelete('CASCADE')
      table.text('name').notNullable()
      table.text('mode').checkIn(['pinned', 'muted'])
      table.bigInteger('dismissed_until')
      table.primary(['household_id', 'name'])
    })
  }

  async down() {
    this.schema.dropTable('shopping_routine_preference')
  }
}
