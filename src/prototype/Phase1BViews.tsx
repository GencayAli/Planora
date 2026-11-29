import { useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { PaperPattern } from './PaperPattern';
import type { NoteCreation, PrototypeState, PrototypeTask } from './types';

type Identity = 'modern' | 'planner' | 'workspace';

const themes = {
  modern: {
    ink: '#213A2C',
    muted: '#5D7063',
    accent: '#2D6242',
    line: '#DCE8DE',
    surface: '#FFFFFF',
    soft: '#F4F8F4',
    paper: '#FFFFFF',
    pattern: '#E5EEE7',
    titleFont: 'System',
  },
  planner: {
    ink: '#463B30',
    muted: '#806F5D',
    accent: '#8A563D',
    line: '#E3D7C5',
    surface: '#FBF6EC',
    soft: '#F4EBDD',
    paper: '#FFFCF4',
    pattern: '#EDE3D3',
    titleFont: 'Georgia',
  },
  workspace: {
    ink: '#23374D',
    muted: '#62758A',
    accent: '#32618B',
    line: '#DCE5EF',
    surface: '#FFFFFF',
    soft: '#F3F7FB',
    paper: '#FFFFFF',
    pattern: '#E8EEF5',
    titleFont: 'System',
  },
} as const;

function SectionHeader({
  label,
  title,
  identity,
}: {
  label: string;
  title: string;
  identity: Identity;
}) {
  const theme = themes[identity];
  return (
    <View style={styles.headingBlock}>
      <Text style={[styles.kicker, { color: theme.muted }]}>{label.toUpperCase()}</Text>
      <Text
        style={[
          styles.heading,
          identity === 'planner' && styles.plannerHeading,
          { color: theme.ink, fontFamily: theme.titleFont },
        ]}
      >
        {title}
      </Text>
    </View>
  );
}

function ContextAction({
  label,
  onPress,
  testID,
  identity,
}: {
  label: string;
  onPress: () => void;
  testID: string;
  identity: Identity;
}) {
  const theme = themes[identity];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.contextAction, { borderColor: theme.line }]}
    >
      <Text style={[styles.contextActionText, { color: theme.accent }]}>{label}</Text>
    </Pressable>
  );
}

export function NotesFlow({ state, identity }: { state: PrototypeState; identity: Identity }) {
  const theme = themes[identity];
  const stage = state.noteStage;
  if (stage === 'editor') return <NoteEditorFlow state={state} identity={identity} />;
  const creating = stage.startsWith('new-');
  const kind = (
    stage === 'new-notebook' ? 'notebook' : stage === 'new-section' ? 'section' : 'page'
  ) as NoteCreation;
  const parentStage =
    stage === 'notebook' ? 'library' : stage === 'section' ? 'notebook' : 'section';
  const title =
    stage === 'library'
      ? identity === 'planner'
        ? 'The notebook shelf'
        : 'Your notebooks'
      : stage === 'notebook'
        ? state.selectedNotebook
        : stage === 'section'
          ? state.selectedSection
          : state.selectedPage;
  const rows = stage === 'notebook' ? state.sectionItems : state.pageItems;
  return (
    <View style={[styles.screen, identity === 'workspace' && styles.workspaceScreen]}>
      {stage !== 'library' ? (
        <Pressable
          accessibilityRole="button"
          onPress={creating ? state.cancelNoteCreate : () => state.setNoteStage(parentStage)}
          style={styles.backButton}
        >
          <Text style={{ color: theme.accent }}>
            ←{' '}
            {creating
              ? 'Back'
              : parentStage === 'library'
                ? 'All notebooks'
                : parentStage === 'notebook'
                  ? state.selectedNotebook
                  : state.selectedSection}
          </Text>
        </Pressable>
      ) : null}
      <SectionHeader
        label={creating ? `Notes / new ${kind}` : `Notes / ${stage}`}
        title={creating ? `New ${kind}` : title}
        identity={identity}
      />
      {state.noteError ? (
        <Text
          testID="note-error"
          accessibilityLiveRegion="polite"
          style={[styles.noteMessage, { color: theme.accent }]}
        >
          {state.noteError}
        </Text>
      ) : null}
      {state.noteLoading ? (
        <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: theme.muted }]}>
          Loading notes…
        </Text>
      ) : null}
      {!creating && (stage === 'notebook' || stage === 'section' || stage === 'page') ? (
        state.noteAction === 'rename' ? (
          <View
            style={[styles.creation, { borderColor: theme.line, backgroundColor: theme.surface }]}
          >
            <TextInput
              testID="note-rename-input"
              accessibilityLabel={`Rename ${stage}`}
              value={state.noteActionDraft}
              onChangeText={state.setNoteActionDraft}
              onSubmitEditing={() => {
                void state.commitNoteRename();
              }}
              style={[styles.input, { borderColor: theme.line, color: theme.ink }]}
            />
            <View style={styles.manageRow}>
              <ContextAction
                testID="note-rename-save"
                label="Save name"
                onPress={() => {
                  void state.commitNoteRename();
                }}
                identity={identity}
              />
              <ContextAction
                testID="note-action-cancel"
                label="Cancel"
                onPress={state.cancelNoteAction}
                identity={identity}
              />
            </View>
          </View>
        ) : state.noteAction === 'delete' ? (
          <View
            style={[styles.creation, { borderColor: theme.line, backgroundColor: theme.surface }]}
          >
            <Text style={[styles.detail, { color: theme.ink }]}>
              {stage === 'page'
                ? 'Delete this page from normal Notes? Its stored content remains soft-deleted.'
                : `Delete this ${stage} and all its child notes from normal Notes? Their stored records remain soft-deleted.`}{' '}
              Recovery is not available in this UI yet.
            </Text>
            <View style={styles.manageRow}>
              <ContextAction
                testID="note-delete-confirm"
                label={`Confirm delete ${stage}`}
                onPress={() => {
                  void state.confirmNoteDelete();
                }}
                identity={identity}
              />
              <ContextAction
                testID="note-action-cancel"
                label="Cancel"
                onPress={state.cancelNoteAction}
                identity={identity}
              />
            </View>
          </View>
        ) : (
          <View style={styles.manageRow}>
            <ContextAction
              testID="note-rename"
              label="Rename"
              onPress={state.startNoteRename}
              identity={identity}
            />
            <ContextAction
              testID="note-delete"
              label="Delete"
              onPress={state.startNoteDelete}
              identity={identity}
            />
            <ContextAction
              testID="note-move-up"
              label="Move up"
              onPress={() => {
                void state.moveSelectedNote(-1);
              }}
              identity={identity}
            />
            <ContextAction
              testID="note-move-down"
              label="Move down"
              onPress={() => {
                void state.moveSelectedNote(1);
              }}
              identity={identity}
            />
          </View>
        )
      ) : null}
      {creating ? (
        <View
          style={[styles.creation, { borderColor: theme.line, backgroundColor: theme.surface }]}
        >
          <TextInput
            testID="note-create-input"
            accessibilityLabel={`${kind} name`}
            placeholder={`Name your ${kind}`}
            value={state.noteDraft}
            onChangeText={state.setNoteDraft}
            onSubmitEditing={state.commitNoteCreate}
            style={[styles.input, { borderColor: theme.line, color: theme.ink }]}
          />
          <ContextAction
            testID="note-create-save"
            label={`Create ${kind}`}
            onPress={() => {
              void state.commitNoteCreate();
            }}
            identity={identity}
          />
        </View>
      ) : stage === 'library' ? (
        <View>
          <View
            style={[
              identity === 'modern' && styles.notebookGrid,
              identity === 'workspace' && styles.workspacePanel,
            ]}
          >
            {state.notebookItems.map((book, index) => (
              <Pressable
                key={book.id}
                testID={index === 0 ? 'open-notebook' : undefined}
                accessibilityRole="button"
                accessibilityLabel={`Open ${book.title}`}
                onPress={() => state.openNotebook(book.id)}
                style={[
                  styles.bookRow,
                  identity === 'modern' && styles.modernBook,
                  identity === 'planner' && styles.plannerBook,
                  identity === 'workspace' && styles.workspaceBook,
                  {
                    borderColor: theme.line,
                    backgroundColor: identity === 'modern' ? book.color : theme.surface,
                  },
                ]}
              >
                <Text style={[styles.bookIcon, { color: theme.accent }]}>{book.icon}</Text>
                <View style={styles.bookCopy}>
                  <Text
                    style={[
                      styles.bookTitle,
                      identity === 'planner' && styles.plannerBookTitle,
                      { color: theme.ink },
                    ]}
                  >
                    {book.title}
                  </Text>
                  <Text style={[styles.detail, { color: theme.muted }]}>{book.detail}</Text>
                </View>
                {identity !== 'modern' ? <Text style={{ color: theme.accent }}>›</Text> : null}
              </Pressable>
            ))}
          </View>
          <ContextAction
            testID="new-notebook"
            label="+ New notebook"
            onPress={() => state.startNoteCreate('notebook')}
            identity={identity}
          />
          <Text style={[styles.subheading, { color: theme.muted }]}>RECENT PAGES</Text>
          {state.recentPages.map((page) => (
            <Pressable
              key={page.id}
              accessibilityRole="button"
              onPress={() => {
                void state.openRecentPage(page.id);
              }}
              style={[styles.listRow, { borderColor: theme.line }]}
            >
              <View style={styles.bookCopy}>
                <Text style={[styles.rowTitle, { color: theme.ink }]}>{page.title}</Text>
                <Text style={[styles.detail, { color: theme.muted }]}>{page.path}</Text>
              </View>
              {page.date ? (
                <Text style={[styles.detail, { color: theme.muted }]}>{page.date}</Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : stage === 'page' ? (
        <ContextAction
          testID="open-editor"
          label="Open editor →"
          onPress={() => {
            void state.setNoteStage('editor');
          }}
          identity={identity}
        />
      ) : (
        <View style={identity === 'workspace' ? styles.workspacePanel : undefined}>
          {rows.map((row, index) => (
            <Pressable
              key={row.id}
              testID={
                index === 0 ? (stage === 'notebook' ? 'open-section' : 'open-page') : undefined
              }
              accessibilityRole="button"
              onPress={() =>
                stage === 'notebook' ? state.openSection(row.id) : state.openPage(row.id)
              }
              style={[
                styles.listRow,
                identity === 'planner' && styles.plannerListRow,
                { borderColor: theme.line },
              ]}
            >
              {identity === 'planner' ? (
                <Text style={[styles.rowIndex, { color: theme.muted }]}>
                  {String(index + 1).padStart(2, '0')}
                </Text>
              ) : null}
              <Text style={[styles.rowTitle, { color: theme.ink }]}>{row.title}</Text>
              <Text style={[styles.rowArrow, { color: theme.accent }]}>›</Text>
            </Pressable>
          ))}
          {rows.length === 0 ? (
            <Text style={[styles.empty, { color: theme.muted }]}>Nothing here yet.</Text>
          ) : null}
          <ContextAction
            testID={stage === 'notebook' ? 'new-section' : 'new-page'}
            label={stage === 'notebook' ? '+ New section' : '+ New page'}
            onPress={() => state.startNoteCreate(stage === 'notebook' ? 'section' : 'page')}
            identity={identity}
          />
        </View>
      )}
    </View>
  );
}

export function NoteEditorFlow({ state, identity }: { state: PrototypeState; identity: Identity }) {
  const theme = themes[identity];
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const tool = (label: string, onPress: () => void, testID: string, selected = false) => (
    <Pressable
      key={testID}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.tool,
        { borderColor: theme.line, backgroundColor: selected ? theme.soft : theme.surface },
      ]}
    >
      <Text style={[styles.toolText, { color: selected ? theme.accent : theme.ink }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.screen, styles.editorScreen]}>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void state.setNoteStage('page');
        }}
        style={styles.backButton}
      >
        <Text style={{ color: theme.accent }}>← {state.selectedPage}</Text>
      </Pressable>
      <View style={styles.editorTitleRow}>
        <Text style={[styles.editorTitle, { color: theme.ink, fontFamily: theme.titleFont }]}>
          {state.selectedPage}
        </Text>
      </View>
      <Text
        testID="note-save-status"
        accessibilityLiveRegion="polite"
        style={[styles.noteMessage, { color: theme.muted }]}
      >
        {state.saveStatus === 'saved'
          ? 'Saved'
          : state.saveStatus === 'unsaved'
            ? 'Unsaved'
            : state.saveStatus === 'saving'
              ? 'Saving…'
              : state.saveStatus === 'conflict'
                ? 'Conflict'
                : 'Save failed'}
      </Text>
      {state.saveStatus !== 'saved' ? (
        <Text style={[styles.detail, { color: theme.muted }]}>
          Only text marked Saved is durable. Keep this editor open until the save completes.
        </Text>
      ) : null}
      {state.saveError ? (
        <Text
          testID="note-save-error"
          accessibilityLiveRegion="polite"
          style={[styles.noteMessage, { color: theme.accent }]}
        >
          {state.saveError}
        </Text>
      ) : null}
      {state.saveStatus === 'failed' ? (
        <Pressable
          testID="note-retry-save"
          accessibilityRole="button"
          onPress={() => {
            void state.retrySave();
          }}
          style={styles.smallAction}
        >
          <Text style={{ color: theme.accent }}>Retry save</Text>
        </Pressable>
      ) : null}
      {state.saveStatus === 'conflict' ? (
        <View>
          <Text style={[styles.detail, { color: theme.muted }]}>Latest saved version:</Text>
          <TextInput
            accessibilityLabel="Latest saved note text"
            multiline
            editable={false}
            value={state.latestSavedText ?? 'This page is no longer available.'}
            style={[styles.conflictCopy, { borderColor: theme.line, color: theme.ink }]}
          />
          {state.latestSavedText !== null ? (
            <Pressable
              testID="note-use-latest"
              accessibilityRole="button"
              onPress={state.useLatestSavedVersion}
              style={styles.smallAction}
            >
              <Text style={{ color: theme.accent }}>
                {state.discardArmed
                  ? 'Confirm: discard draft and use saved version'
                  : 'Use latest saved version'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {state.saveStatus === 'failed' || state.saveStatus === 'conflict' ? (
        <Pressable
          testID="note-select-draft"
          accessibilityRole="button"
          onPress={() => {
            inputRef.current?.focus();
            inputRef.current?.setNativeProps({
              selection: { start: 0, end: state.noteText.length },
            });
          }}
          style={styles.smallAction}
        >
          <Text style={{ color: theme.accent }}>Select draft to copy</Text>
        </Pressable>
      ) : null}
      {state.saveStatus === 'failed' || state.saveStatus === 'conflict' ? (
        <Pressable
          testID="note-discard-draft"
          accessibilityRole="button"
          onPress={state.discardDraftAndLeave}
          style={styles.smallAction}
        >
          <Text style={{ color: theme.accent }}>
            {state.leaveArmed
              ? 'Confirm: discard unsaved draft and return to notebooks'
              : 'Close without saving'}
          </Text>
        </Pressable>
      ) : null}
      <View style={styles.toolsRow}>
        {tool('Text', () => state.setEditorTool('text'), 'tool-text', state.editorTool === 'text')}
        {tool('Pen', () => state.setEditorTool('pen'), 'tool-pen', state.editorTool === 'pen')}
        {tool(
          'Eraser',
          () => state.setEditorTool('eraser'),
          'tool-eraser',
          state.editorTool === 'eraser',
        )}
        {tool('Undo', state.undoNoteText, 'tool-undo')}
        {tool(
          'Tools',
          () => state.setToolsExpanded(!state.toolsExpanded),
          'tools-menu',
          state.toolsExpanded,
        )}
      </View>
      {state.toolsExpanded ? (
        <View style={[styles.extraTools, { borderColor: theme.line, backgroundColor: theme.soft }]}>
          <View style={styles.toolsRow}>
            {tool(
              'Highlighter',
              () => state.setEditorTool('highlight'),
              'tool-highlight',
              state.editorTool === 'highlight',
            )}
            {tool('Redo', state.redoNoteText, 'tool-redo')}
          </View>
          <Text style={[styles.subheading, { color: theme.muted }]}>PAPER BACKGROUND</Text>
          <View style={styles.toolsRow}>
            {(['blank', 'lined', 'grid'] as const).map((paper) =>
              tool(
                paper.charAt(0).toUpperCase() + paper.slice(1),
                () => state.setPaperStyle(paper),
                `paper-${paper}`,
                state.paperStyle === paper,
              ),
            )}
          </View>
        </View>
      ) : null}
      <View
        style={[
          styles.canvas,
          identity === 'planner' && styles.plannerCanvas,
          identity === 'workspace' && styles.workspaceCanvas,
          { backgroundColor: theme.paper, borderColor: theme.line },
        ]}
      >
        <PaperPattern style={state.paperStyle} color={theme.pattern} />
        {state.editorTool === 'text' ? (
          <TextInput
            ref={inputRef}
            testID="note-text"
            multiline
            accessibilityLabel="Note text"
            placeholder="Start writing..."
            value={state.noteText}
            onChangeText={state.setNoteText}
            style={[
              styles.canvasInput,
              { color: theme.ink, fontFamily: identity === 'planner' ? 'Georgia' : 'System' },
            ]}
            textAlignVertical="top"
          />
        ) : (
          <View style={styles.canvasPreview}>
            <Text style={[styles.detail, { color: theme.muted }]}>
              {state.editorTool === 'pen'
                ? 'Pen selected'
                : state.editorTool === 'highlight'
                  ? 'Highlighter selected'
                  : 'Eraser selected'}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

function TaskRow({
  task,
  state,
  identity,
}: {
  task: PrototypeTask;
  state: PrototypeState;
  identity: Identity;
}) {
  const theme = themes[identity];
  const checked = state.completedTaskIds.includes(task.id);
  const editing = state.taskEditorId === task.id;
  return (
    <View
      style={[
        styles.taskRow,
        identity === 'workspace' && styles.workspaceTask,
        { borderColor: theme.line },
      ]}
    >
      <Pressable
        testID={`task-${task.id}`}
        accessibilityRole="checkbox"
        accessibilityLabel={task.title}
        accessibilityState={{ checked }}
        onPress={() => state.toggleTask(task.id)}
        style={styles.checkboxTouch}
      >
        <View
          style={[
            styles.checkbox,
            { borderColor: theme.accent, backgroundColor: checked ? theme.accent : 'transparent' },
          ]}
        >
          {checked ? <Text style={styles.check}>✓</Text> : null}
        </View>
      </Pressable>
      {editing ? (
        <View style={styles.taskBody}>
          {state.taskEditConflict ? (
            <View>
              <Text style={[styles.detail, { color: theme.accent }]}>
                Latest saved task: {task.title} · {task.detail} ·{' '}
                {task.description || 'No description'}. Your draft is still below.
              </Text>
              <Pressable
                testID="task-review-conflict"
                accessibilityRole="button"
                onPress={state.acknowledgeTaskConflict}
                style={styles.smallAction}
              >
                <Text style={{ color: theme.accent }}>Apply my draft to latest task</Text>
              </Pressable>
            </View>
          ) : null}
          <TextInput
            testID={`task-edit-${task.id}`}
            accessibilityLabel="Edit task title"
            value={state.taskEditDraft}
            onChangeText={state.setTaskEditDraft}
            onSubmitEditing={state.saveTaskEdit}
            style={[styles.taskEditInput, { borderColor: theme.line, color: theme.ink }]}
          />
          <TextInput
            testID={`task-description-${task.id}`}
            accessibilityLabel="Task description"
            placeholder="Description (optional)"
            multiline
            value={state.taskDescriptionDraft}
            onChangeText={state.setTaskDescriptionDraft}
            style={[styles.taskEditInput, { borderColor: theme.line, color: theme.ink }]}
          />
          <TextInput
            testID={`task-due-${task.id}`}
            accessibilityLabel="Due date"
            placeholder="Due date YYYY-MM-DD (optional)"
            value={state.taskDueDraft}
            onChangeText={state.setTaskDueDraft}
            style={[styles.taskEditInput, { borderColor: theme.line, color: theme.ink }]}
          />
          <View style={styles.editActions}>
            {(['work', 'personal'] as const).map((owner) => (
              <Pressable
                key={owner}
                testID={`task-owner-${owner}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: state.taskOwnerDraft === owner }}
                onPress={() => state.setTaskOwnerDraft(owner)}
                style={styles.smallAction}
              >
                <Text
                  style={{ color: state.taskOwnerDraft === owner ? theme.accent : theme.muted }}
                >
                  {owner === 'work' ? 'Work' : 'Personal'}
                </Text>
              </Pressable>
            ))}
            {([0, 1, 2] as const).map((priority) => (
              <Pressable
                key={priority}
                testID={`task-priority-${priority}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: state.taskPriorityDraft === priority }}
                onPress={() => state.setTaskPriorityDraft(priority)}
                style={styles.smallAction}
              >
                <Text
                  style={{
                    color: state.taskPriorityDraft === priority ? theme.accent : theme.muted,
                  }}
                >
                  {priority === 2 ? 'High' : priority === 1 ? 'Medium' : 'Normal'}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.editActions}>
            <Pressable
              accessibilityRole="button"
              onPress={state.cancelTaskEdit}
              style={styles.smallAction}
            >
              <Text style={{ color: theme.muted }}>Cancel</Text>
            </Pressable>
            <Pressable
              testID="save-task-edit"
              accessibilityRole="button"
              onPress={state.saveTaskEdit}
              style={styles.smallAction}
            >
              <Text style={{ color: theme.accent }}>Done</Text>
            </Pressable>
            <Pressable
              testID={`task-move-up-${task.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Move ${task.title} up`}
              onPress={() => state.moveTask(task.id, -1)}
              style={styles.smallAction}
            >
              <Text style={{ color: theme.accent }}>Move up</Text>
            </Pressable>
            <Pressable
              testID={`task-move-down-${task.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Move ${task.title} down`}
              onPress={() => state.moveTask(task.id, 1)}
              style={styles.smallAction}
            >
              <Text style={{ color: theme.accent }}>Move down</Text>
            </Pressable>
            <Pressable
              testID={`task-delete-${task.id}`}
              accessibilityRole="button"
              onPress={() =>
                state.taskDeleteArmed ? state.deleteTask(task.id) : state.setTaskDeleteArmed(true)
              }
              style={styles.smallAction}
            >
              <Text style={{ color: theme.accent }}>
                {state.taskDeleteArmed ? 'Confirm delete' : 'Delete'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          testID={`edit-task-${task.id}`}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${task.title}`}
          onPress={() => state.startTaskEdit(task.id)}
          style={styles.taskBody}
        >
          <Text
            style={[
              styles.taskTitle,
              checked && styles.completedTask,
              { color: checked ? theme.muted : theme.ink },
            ]}
          >
            {task.title}
          </Text>
          {identity !== 'modern' ? (
            <Text style={[styles.detail, { color: theme.muted }]}>{task.detail}</Text>
          ) : null}
        </Pressable>
      )}
    </View>
  );
}

export function TasksFlow({ state, identity }: { state: PrototypeState; identity: Identity }) {
  const theme = themes[identity];
  const today = state.taskItems.filter((task) => task.dueBucket === 'today');
  const upcoming = state.taskItems.filter((task) => task.dueBucket === 'upcoming');
  const other = state.taskItems.filter((task) => task.dueBucket === 'other');
  return (
    <View style={styles.screen}>
      <SectionHeader
        label={identity === 'planner' ? 'Chapter 04 / Tasks' : 'Tasks'}
        title={identity === 'planner' ? 'The daily list' : 'Your tasks'}
        identity={identity}
      />
      <Text style={[styles.detail, { color: theme.muted }]}>{state.taskOpenCount} open</Text>
      <Text style={[styles.detail, { color: theme.muted }]}>
        Older Tasks saved in the previous storage are not shown here yet; those records remain
        preserved.
      </Text>
      {state.taskError ? (
        <Text
          testID="task-error"
          accessibilityLiveRegion="polite"
          style={[styles.detail, { color: theme.accent }]}
        >
          {state.taskError}
        </Text>
      ) : null}
      {state.taskLoading ? (
        <Text
          testID="task-loading"
          accessibilityLiveRegion="polite"
          style={[styles.detail, { color: theme.muted }]}
        >
          Loading tasks…
        </Text>
      ) : null}
      <View style={styles.editActions}>
        {(['all', 'work', 'personal'] as const).map((scope) => (
          <Pressable
            key={scope}
            testID={`task-filter-${scope}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: state.taskScope === scope }}
            onPress={() => state.setTaskScope(scope)}
            style={styles.smallAction}
          >
            <Text style={{ color: state.taskScope === scope ? theme.accent : theme.muted }}>
              {scope === 'all' ? 'All' : scope === 'work' ? 'Work' : 'Personal'}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.editActions}>
        {(['active', 'completed', 'all'] as const).map((view) => (
          <Pressable
            key={view}
            testID={`task-status-${view}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: state.taskStatusView === view }}
            onPress={() => state.setTaskStatusView(view)}
            style={styles.smallAction}
          >
            <Text style={{ color: state.taskStatusView === view ? theme.accent : theme.muted }}>
              {view === 'active' ? 'Active' : view === 'completed' ? 'Completed' : 'All statuses'}
            </Text>
          </Pressable>
        ))}
      </View>
      <View
        style={[identity === 'workspace' && styles.workspacePanel, { borderColor: theme.line }]}
      >
        <Text style={[styles.subheading, { color: theme.muted }]}>TODAY</Text>
        {today.map((task) => (
          <TaskRow key={task.id} task={task} state={state} identity={identity} />
        ))}
        <TextInput
          testID="inline-task-entry"
          accessibilityLabel="Add a task"
          placeholder="Add a task..."
          value={state.taskDraft}
          onChangeText={state.setTaskDraft}
          onSubmitEditing={state.addTaskFromInline}
          returnKeyType="done"
          style={[styles.inlineEntry, { borderColor: theme.line, color: theme.ink }]}
        />
        <Pressable
          testID="task-create"
          accessibilityRole="button"
          accessibilityLabel="Add task"
          onPress={state.addTaskFromInline}
          style={styles.smallAction}
        >
          <Text style={{ color: theme.accent }}>Add task</Text>
        </Pressable>
        {state.taskScope === 'all' ? (
          <View style={styles.editActions}>
            {(['work', 'personal'] as const).map((owner) => (
              <Pressable
                key={owner}
                testID={`task-create-owner-${owner}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: state.taskCreateOwner === owner }}
                onPress={() => state.setTaskCreateOwner(owner)}
                style={styles.smallAction}
              >
                <Text
                  style={{ color: state.taskCreateOwner === owner ? theme.accent : theme.muted }}
                >
                  {owner === 'work' ? 'Work' : 'Personal'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      <View
        style={[
          styles.upcoming,
          identity === 'workspace' && styles.workspacePanel,
          { borderColor: theme.line },
        ]}
      >
        <Text style={[styles.subheading, { color: theme.muted }]}>COMING UP</Text>
        {upcoming.map((task) => (
          <TaskRow key={task.id} task={task} state={state} identity={identity} />
        ))}
        {other.map((task) => (
          <TaskRow key={task.id} task={task} state={state} identity={identity} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { width: '100%', maxWidth: 980, paddingBottom: 24 },
  workspaceScreen: { maxWidth: 1060 },
  headingBlock: { marginBottom: 16 },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.5, marginBottom: 7 },
  heading: { fontSize: 26, fontWeight: '700' },
  plannerHeading: { fontSize: 30, fontWeight: '400' },
  backButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginBottom: 4 },
  contextAction: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    justifyContent: 'center',
    marginTop: 6,
  },
  manageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 12 },
  contextActionText: { fontSize: 14, fontWeight: '600' },
  creation: { borderWidth: 1, borderRadius: 10, padding: 14 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 12,
    fontSize: 15,
    backgroundColor: '#FFFFFF',
  },
  notebookGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  bookRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderWidth: 1,
  },
  modernBook: {
    width: '48%',
    minWidth: 145,
    borderRadius: 12,
    alignItems: 'flex-start',
    flexDirection: 'column',
    minHeight: 136,
  },
  plannerBook: { borderLeftWidth: 4, borderTopWidth: 0, borderRightWidth: 0, marginBottom: 2 },
  workspaceBook: { borderWidth: 0, borderBottomWidth: 1 },
  bookIcon: { fontSize: 20 },
  bookCopy: { flex: 1, minWidth: 0 },
  bookTitle: { fontSize: 16, fontWeight: '700' },
  plannerBookTitle: { fontFamily: 'Georgia', fontWeight: '400', fontSize: 18 },
  detail: { fontSize: 12, lineHeight: 18 },
  subheading: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginTop: 22,
    marginBottom: 8,
  },
  listRow: {
    minHeight: 52,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  plannerListRow: { minHeight: 62 },
  rowIndex: { fontFamily: 'Georgia', fontSize: 13, width: 25 },
  rowTitle: { fontSize: 15, flex: 1 },
  rowArrow: { fontSize: 20 },
  empty: { paddingVertical: 16, fontSize: 14 },
  workspacePanel: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingBottom: 8,
    backgroundColor: '#FFFFFF',
  },
  editorScreen: { flex: 1, minHeight: 560 },
  editorTitleRow: { marginTop: 2, marginBottom: 12 },
  editorTitle: { fontSize: 20, fontWeight: '700' },
  toolsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tool: {
    minHeight: 44,
    minWidth: 48,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolText: { fontSize: 12, fontWeight: '600' },
  extraTools: { borderWidth: 1, borderRadius: 8, padding: 10, marginTop: 10 },
  canvas: {
    marginTop: 12,
    minHeight: 530,
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  plannerCanvas: {
    borderRadius: 0,
    borderWidth: 0,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    shadowColor: '#7D6349',
    shadowOpacity: 0.12,
    shadowRadius: 12,
  },
  workspaceCanvas: { borderRadius: 4 },
  canvasInput: { flex: 1, minHeight: 500, padding: 22, fontSize: 16, lineHeight: 26 },
  canvasPreview: { flex: 1, padding: 22 },
  noteMessage: { fontSize: 13, marginBottom: 8 },
  conflictCopy: { maxHeight: 150, minHeight: 60, borderWidth: 1, padding: 10, marginVertical: 8 },
  plannerDate: { fontFamily: 'Georgia', fontSize: 14, marginBottom: 12 },
  taskRow: { minHeight: 54, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center' },
  workspaceTask: { minHeight: 62 },
  checkboxTouch: {
    minWidth: 44,
    minHeight: 48,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderWidth: 1.5,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { color: '#FFFFFF', fontSize: 14, lineHeight: 18 },
  taskBody: { flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: 6 },
  taskTitle: { fontSize: 15 },
  completedTask: { textDecorationLine: 'line-through' },
  taskEditInput: {
    borderWidth: 1,
    borderRadius: 6,
    minHeight: 44,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
  },
  editActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  smallAction: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' },
  inlineEntry: { minHeight: 48, borderBottomWidth: 1, fontSize: 15, paddingLeft: 44, marginTop: 6 },
  upcoming: { marginTop: 16 },
});
