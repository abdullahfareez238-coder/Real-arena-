import React, { useEffect, useRef, useState } from 'react';
import { CheckCheck, Check, Plus, Send, Users } from 'lucide-react';
import type { ChatMessageDoc, ConversationDoc, PlayerProfile } from '../types/arena.ts';

interface Props {
  myProfile: PlayerProfile;
  friendsList: PlayerProfile[];
  conversations: ConversationDoc[];
  activeConvId: string | null;
  setActiveConvId: (id: string | null) => void;
  messages: ChatMessageDoc[];
  onSendMessage: (convId: string, text: string) => Promise<void>;
  onCreateGroupChat: (title: string, friendUids: string[]) => Promise<string | null>;
}

function formatMessageTime(ts: unknown): string {
  const ms = (ts as { toMillis?: () => number })?.toMillis?.();
  if (!ms) return 'Sending...';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MessagesView({
  myProfile,
  friendsList,
  conversations,
  activeConvId,
  setActiveConvId,
  messages,
  onSendMessage,
  onCreateGroupChat,
}: Props) {
  const [draft, setDraft] = useState('');
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [groupError, setGroupError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConvId]);

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !draft.trim()) return;
    const text = draft;
    setDraft('');
    await onSendMessage(activeConvId, text);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupError(null);
    try {
      await onCreateGroupChat(groupTitle, selectedFriends);
      setShowGroupModal(false);
      setGroupTitle('');
      setSelectedFriends([]);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Unable to create group chat.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Squad Comms</h2>
          <p className="text-sm text-slate-400">
            Real-time private messages and multi-player group channels.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowGroupModal(true)}
          className="min-h-[44px] px-4 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-semibold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Group Chat
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[460px]">
        {/* Thread List */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0d121f] border border-white/10 p-3 space-y-2 overflow-y-auto max-h-[520px]">
          {conversations.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <p className="text-sm font-medium text-slate-300">No conversations yet</p>
              <p className="text-xs text-slate-500">
                Open a direct message from your Friends roster or create a Group Chat.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConvId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`w-full text-left rounded-xl p-3 border transition-colors ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-400/50'
                      : 'bg-[#07090f] border-white/5 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">
                      {conv.title}
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {conv.type === 'group' ? `${conv.memberUids.length} members` : 'Direct'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 truncate mt-1">
                    {conv.lastMessageText || 'No messages yet'}
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Active Chat Pane */}
        <div className="lg:col-span-8 rounded-2xl bg-[#0d121f] border border-white/10 flex flex-col overflow-hidden h-[520px]">
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-600" />
              <p className="text-sm font-semibold text-slate-300">Select a Channel</p>
              <p className="text-xs text-slate-500 max-w-xs">
                Pick a conversation on the left or start a new squad group chat.
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white truncate">{activeConv.title}</h3>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {activeConv.memberUids.length} participants
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const mine = m.senderUid === myProfile.uid;
                  const deliveredCount = (m.deliveredTo || []).filter(
                    (u) => u !== m.senderUid
                  ).length;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <span className="text-[11px] text-slate-400 mb-1 px-1">
                        {mine ? 'You' : m.senderUsername} · {formatMessageTime(m.createdAt)}
                      </span>
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          mine
                            ? 'bg-cyan-500 text-slate-950 font-medium'
                            : 'bg-[#151c2f] text-slate-100 border border-white/10'
                        }`}
                      >
                        {m.text}
                      </div>
                      {mine && (
                        <span className="text-[11px] text-slate-400 mt-1 px-1 flex items-center gap-1">
                          {deliveredCount > 0 ? (
                            <>
                              <CheckCheck className="w-3.5 h-3.5 text-cyan-400" />
                              Delivered
                            </>
                          ) : (
                            <>
                              <Check className="w-3.5 h-3.5 text-slate-500" />
                              Sent
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              <form
                onSubmit={handleSend}
                className="p-3 border-t border-white/10 flex items-center gap-2 bg-[#090d17]"
              >
                <input
                  type="text"
                  maxLength={1000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Transmit message..."
                  className="flex-1 min-h-[44px] rounded-xl bg-[#07090f] border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  aria-label="Send message"
                  className="min-h-[44px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm flex items-center gap-1.5 disabled:opacity-40 transition-colors"
                >
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Create Group Chat Modal */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md rounded-2xl bg-[#0d121f] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-bold text-white">Create Squad Group Chat</h3>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Channel Name</span>
              <input
                type="text"
                required
                maxLength={60}
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="e.g. Downtown Alpha Squad"
                className="w-full min-h-[44px] rounded-xl bg-[#07090f] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-violet-400"
              />
            </label>

            <div className="space-y-2">
              <span className="text-xs font-medium text-slate-300">Select Friends</span>
              {friendsList.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Add friends first in the Friends tab before creating a group chat.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1.5">
                  {friendsList.map((f) => {
                    const checked = selectedFriends.includes(f.uid);
                    return (
                      <label
                        key={f.uid}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-[#07090f] border border-white/10 cursor-pointer"
                      >
                        <span className="text-sm text-white">{f.username}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedFriends((prev) =>
                              prev.includes(f.uid)
                                ? prev.filter((id) => id !== f.uid)
                                : [...prev, f.uid]
                            )
                          }
                          className="w-4 h-4 accent-violet-500"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {groupError && <p className="text-xs text-red-400">{groupError}</p>}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="min-h-[42px] px-4 rounded-xl text-sm text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={friendsList.length === 0}
                className="min-h-[42px] px-5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-semibold text-sm disabled:opacity-40"
              >
                Create Channel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
