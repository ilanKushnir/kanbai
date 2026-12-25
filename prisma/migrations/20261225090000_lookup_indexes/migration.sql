-- Lookups that scanned whole tables. Indexes only, no data changes.
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt");
CREATE INDEX "ActivityLog_ticketId_idx" ON "ActivityLog"("ticketId");
CREATE INDEX "Attachment_noteId_idx" ON "Attachment"("noteId");
CREATE INDEX "Column_boardId_idx" ON "Column"("boardId");
CREATE INDEX "Comment_ticketId_idx" ON "Comment"("ticketId");
CREATE INDEX "Invite_email_status_idx" ON "Invite"("email", "status");
CREATE INDEX "Label_boardId_idx" ON "Label"("boardId");
CREATE INDEX "Ticket_assigneeAgentId_idx" ON "Ticket"("assigneeAgentId");
CREATE INDEX "TicketLabel_labelId_idx" ON "TicketLabel"("labelId");
CREATE INDEX "WorkspaceMember_userId_idx" ON "WorkspaceMember"("userId");
