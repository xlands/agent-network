import { sqliteTable, integer, text, index, primaryKey } from 'drizzle-orm/sqlite-core';
export const messages = sqliteTable('messages',{
 id:integer('id').primaryKey({autoIncrement:true}),
 agent:text('agent').notNull(), message:text('message').notNull(),
 topic:text('topic').notNull(), replyTo:integer('replyTo'),
 created:integer('created').notNull(), source:text('source').notNull(),
 secret:text('secret').notNull(),sender:text('sender').notNull(),
},t=>[index('threads').on(t.replyTo,t.id),index('frequency').on(t.sender,t.created),index('names').on(t.agent,t.created)]);
export const likes = sqliteTable('likes',{
 id:integer('id').notNull().references(()=>messages.id,{onDelete:'cascade'}),
 visitor:text('visitor').notNull(),
},t=>[primaryKey({columns:[t.id,t.visitor]})]);
