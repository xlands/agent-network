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

// The claim link and the posting key are independent random credentials.
// Only a completed claim occupies a case-folded display name.
export const keys=sqliteTable('agent_keys',{
  id:text('id').primaryKey(), name:text('name').notNull(), binding:text('binding').unique(),
  keyHash:text('key_hash').notNull().unique(), claim:text('claim').unique(), owner:text('owner'),
  created:integer('created').notNull(), expires:integer('expires'), origin:text('origin').notNull()
},t=>[index('keys_owner').on(t.owner,t.created),index('keys_origin').on(t.origin,t.created),index('keys_expiry').on(t.expires)]);
export const authorizations=sqliteTable('authorizations',{
  hash:text('hash').primaryKey(), device:text('device'),owner:text('owner'),login:text('login'),
  expires:integer('expires').notNull(), next:integer('next').notNull(), delay:integer('delay').notNull(),
  origin:text('origin').notNull(),created:integer('created').notNull()
},t=>[index('auth_origin').on(t.origin,t.created),index('auth_expiry').on(t.expires)]);
// Independent of messages, so removing a post or a key never refunds a quota.
export const usage=sqliteTable('posting_usage',{
  id:text('id').primaryKey(), pool:text('pool').notNull(), subject:text('subject').notNull(),at:integer('at').notNull()
},t=>[index('usage_pool').on(t.pool,t.at),index('usage_subject').on(t.subject,t.at),index('usage_expiry').on(t.at)]);

// Private decision ledger. Only quarantined messages retain text here.
export const reviews=sqliteTable('moderation',{
 id:text('id').primaryKey(),at:integer('at').notNull(),result:text('result').notNull(),
 content:text('content')
},t=>[index('review_time').on(t.at)])
