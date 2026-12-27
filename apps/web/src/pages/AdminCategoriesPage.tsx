import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  createCategory,
  deleteCategory,
  fetchCategories,
  updateCategory,
  type CategoryCreateInput,
  type CategoryNode,
  type CategoryUpdateInput,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, ForbiddenState, LoadingState } from '../components/states';
import {
  buildCategoryParentOptions,
  countCategoryNodes,
  findCategoryNode,
} from '../taxonomy/category-tree';
import { categoryErrorMessage } from '../taxonomy/errors';
import { Alert } from '../ui/Alert';
import { useConfirm } from '../ui/confirm';

type CategoryFormMode = 'create' | 'edit';

type EditableCategoryField = 'name' | 'slug' | 'description' | 'parentId' | 'sortOrder';

interface CategoryFormState {
  mode: CategoryFormMode;
  editingId: string | null;
  parentId: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: string;
}

const EMPTY_CATEGORY_FORM: CategoryFormState = {
  mode: 'create',
  editingId: null,
  parentId: '',
  name: '',
  slug: '',
  description: '',
  sortOrder: '0',
};

const MAX_SORT_ORDER = 1_000_000;

function formFromNode(node: CategoryNode): CategoryFormState {
  return {
    mode: 'edit',
    editingId: node.id,
    parentId: node.parentId ?? '',
    name: node.name,
    slug: node.slug,
    description: node.description ?? '',
    sortOrder: String(node.sortOrder),
  };
}

interface CategoryTreeProps {
  nodes: CategoryNode[];
  busyId: string | null;
  disabled: boolean;
  nested?: boolean;
  onEdit: (node: CategoryNode) => void;
  onMove: (node: CategoryNode) => void;
  onCreateChild: (node: CategoryNode) => void;
  onDelete: (node: CategoryNode) => void;
}

function CategoryTree({
  nodes,
  busyId,
  disabled,
  nested = false,
  onEdit,
  onMove,
  onCreateChild,
  onDelete,
}: CategoryTreeProps) {
  const listClassName = nested ? 'category-tree category-tree--nested' : 'category-tree';

  return (
    <ul className={listClassName}>
      {nodes.map((node) => {
        const isBusy = busyId === node.id;
        const actionsDisabled = disabled || busyId !== null;

        return (
          <li className="category-node" key={node.id}>
            <div className="category-node-row">
              <div className="category-node-main">
                <div className="category-node-title">
                  <strong>{node.name}</strong>
                  <code className="taxonomy-slug">/{node.slug}</code>
                  <span className="taxonomy-badge">сортировка: {node.sortOrder}</span>
                  {node.children.length > 0 ? (
                    <span className="taxonomy-badge">дочерних: {node.children.length}</span>
                  ) : null}
                </div>
                {node.description ? (
                  <p className="category-node-description">{node.description}</p>
                ) : null}
              </div>

              <div className="taxonomy-node-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={actionsDisabled}
                  aria-label={`Редактировать категорию ${node.name}`}
                  onClick={() => onEdit(node)}
                >
                  Редактировать
                </button>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={actionsDisabled}
                  aria-label={`Переместить категорию ${node.name}`}
                  onClick={() => onMove(node)}
                >
                  Переместить
                </button>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={actionsDisabled}
                  aria-label={`Добавить дочернюю категорию в ${node.name}`}
                  onClick={() => onCreateChild(node)}
                >
                  Добавить дочернюю
                </button>
                <button
                  className="button button--danger button--small"
                  type="button"
                  disabled={actionsDisabled}
                  aria-label={`Удалить категорию ${node.name}`}
                  onClick={() => onDelete(node)}
                >
                  {isBusy ? 'Удаляем…' : 'Удалить'}
                </button>
              </div>
            </div>

            {node.children.length > 0 ? (
              <CategoryTree
                nodes={node.children}
                busyId={busyId}
                disabled={disabled}
                nested
                onEdit={onEdit}
                onMove={onMove}
                onCreateChild={onCreateChild}
                onDelete={onDelete}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function AdminCategoriesPage() {
  const { status: authStatus, user } = useAuth();
  const confirm = useConfirm();
  const [tree, setTree] = useState<CategoryNode[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeMessage, setTreeMessage] = useState<string | null>(null);
  const [form, setForm] = useState<CategoryFormState>(EMPTY_CATEGORY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const formPanelRef = useRef<HTMLElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const parentSelectRef = useRef<HTMLSelectElement>(null);
  const isAdmin = authStatus === 'authenticated' && user?.globalRole === 'admin';
  const isEditing = form.mode === 'edit' && form.editingId !== null;
  const editingNode = form.editingId ? findCategoryNode(tree ?? [], form.editingId) : null;
  const parentOptions = buildCategoryParentOptions(tree ?? [], isEditing ? form.editingId : null);
  const categoryCount = tree ? countCategoryNodes(tree) : 0;
  const formTitle = isEditing
    ? `Редактирование категории${editingNode ? ` «${editingNode.name}»` : ''}`
    : form.parentId
      ? 'Новая дочерняя категория'
      : 'Новая корневая категория';

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    let active = true;

    fetchCategories()
      .then((response) => {
        if (!active) {
          return;
        }

        const categories = response.items;
        setTree(categories);
        setTreeError(null);
        setForm((current) => {
          if (current.mode === 'edit' && current.editingId) {
            return findCategoryNode(categories, current.editingId)
              ? current
              : { ...EMPTY_CATEGORY_FORM };
          }

          if (current.parentId && !findCategoryNode(categories, current.parentId)) {
            return { ...current, parentId: '' };
          }

          return current;
        });
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setTree(null);
        setTreeError(categoryErrorMessage(requestError, 'Не удалось загрузить категории'));
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isAdmin, reloadToken]);

  function retryLoad(): void {
    setTreeError(null);
    setLoading(true);
    setReloadToken((value) => value + 1);
  }

  function revealForm(focus: 'name' | 'parent'): void {
    formPanelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });

    if (focus === 'parent') {
      parentSelectRef.current?.focus();
      return;
    }

    nameInputRef.current?.focus();
  }

  function updateField(field: EditableCategoryField, value: string): void {
    setForm((current) => ({ ...current, [field]: value }));
    setFormError(null);
    setFormMessage(null);
  }

  function startCreateRoot(): void {
    setForm({ ...EMPTY_CATEGORY_FORM });
    setFormError(null);
    setFormMessage(null);
    revealForm('name');
  }

  function startCreateChild(node: CategoryNode): void {
    setForm({ ...EMPTY_CATEGORY_FORM, parentId: node.id });
    setFormError(null);
    setFormMessage(null);
    revealForm('name');
  }

  function startEdit(node: CategoryNode): void {
    setForm(formFromNode(node));
    setFormError(null);
    setFormMessage(null);
    revealForm('name');
  }

  function startMove(node: CategoryNode): void {
    setForm(formFromNode(node));
    setFormError(null);
    setFormMessage(null);
    revealForm('parent');
  }

  function clearCreateForm(): void {
    setForm((current) => ({ ...EMPTY_CATEGORY_FORM, parentId: current.parentId }));
    setFormError(null);
    setFormMessage(null);
  }

  function cancelEdit(): void {
    setForm({ ...EMPTY_CATEGORY_FORM });
    setFormError(null);
    setFormMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (saving || loading) {
      return;
    }

    const name = form.name.trim();
    const slug = form.slug.trim();
    const description = form.description.trim();
    const sortOrderRaw = form.sortOrder.trim();
    const sortOrder = Number(sortOrderRaw);
    const parentId = form.parentId || null;
    const editingId = form.mode === 'edit' ? form.editingId : null;

    if (!name) {
      setFormError('Укажите название категории.');
      return;
    }

    if (name.length > 120) {
      setFormError('Название категории не должно превышать 120 символов.');
      return;
    }

    if (slug.length > 120) {
      setFormError('Slug не должен превышать 120 символов.');
      return;
    }

    if (description.length > 2000) {
      setFormError('Описание не должно превышать 2000 символов.');
      return;
    }

    if (
      sortOrderRaw === '' ||
      !Number.isInteger(sortOrder) ||
      sortOrder < 0 ||
      sortOrder > MAX_SORT_ORDER
    ) {
      setFormError('Порядок сортировки — целое число от 0 до 1 000 000.');
      return;
    }

    if (editingId && parentId === editingId) {
      setFormError('Категория не может быть собственным родителем.');
      return;
    }

    setSaving(true);
    setFormError(null);
    setFormMessage(null);
    setTreeError(null);
    setTreeMessage(null);

    try {
      if (editingId) {
        const payload: CategoryUpdateInput = {
          name,
          description: description || null,
          parentId,
          sortOrder,
        };

        if (slug) {
          payload.slug = slug;
        }

        const updated = await updateCategory(editingId, payload);
        setForm(formFromNode(updated));
        setFormMessage(`Категория «${updated.name}» сохранена.`);
      } else {
        const payload: CategoryCreateInput = { name, sortOrder };

        if (slug) {
          payload.slug = slug;
        }

        if (description) {
          payload.description = description;
        }

        if (parentId) {
          payload.parentId = parentId;
        }

        const created = await createCategory(payload);
        setForm({ ...EMPTY_CATEGORY_FORM, parentId: parentId ?? '' });
        setFormMessage(
          parentId
            ? `Категория «${created.name}» создана в выбранной родительской категории.`
            : `Категория «${created.name}» создана.`,
        );
      }

      setLoading(true);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setFormError(
        categoryErrorMessage(
          requestError,
          editingId ? 'Не удалось сохранить категорию' : 'Не удалось создать категорию',
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(node: CategoryNode): Promise<void> {
    if (saving || loading || busyId !== null) {
      return;
    }

    const childWarning =
      node.children.length > 0
        ? ` Внутри есть дочерние категории (${node.children.length}) — сначала удалите или переместите их.`
        : '';

    const confirmed = await confirm({
      title: 'Удаление категории',
      message: `Удалить категорию «${node.name}»?${childWarning} Действие необратимо.`,
      confirmLabel: 'Удалить',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    setBusyId(node.id);
    setTreeError(null);
    setTreeMessage(null);
    setFormError(null);
    setFormMessage(null);

    try {
      await deleteCategory(node.id);
      setForm((current) =>
        current.editingId === node.id || (current.mode === 'create' && current.parentId === node.id)
          ? { ...EMPTY_CATEGORY_FORM }
          : current,
      );
      setTreeMessage(`Категория «${node.name}» удалена.`);
      setLoading(true);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setTreeError(categoryErrorMessage(requestError, 'Не удалось удалить категорию'));
    } finally {
      setBusyId(null);
    }
  }

  if (authStatus === 'loading') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <LoadingState label="Проверяем сессию…" compact />
        </div>
      </section>
    );
  }

  if (authStatus === 'anonymous' || !user) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Нужен вход"
            description="Управление категориями доступно только после входа."
            action={
              <Link className="button" to="/login">
                Войти
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  if (user.globalRole !== 'admin') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Доступ запрещён"
            description="Управление категориями доступно только администраторам платформы."
            action={
              <Link className="button" to="/">
                На главную
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide taxonomy-card">
        <p className="eyebrow">Администрирование</p>
        <h1 className="auth-title">Категории</h1>
        <p className="muted">
          Дерево глобальных категорий: создание, редактирование, перемещение, сортировка и удаление.
          Удалить можно только пустую категорию без дочерних категорий. Изменения записываются в
          журнал аудита.
        </p>

        <div className="taxonomy-layout">
          <section className="taxonomy-panel" aria-labelledby="category-tree-title">
            <div className="taxonomy-panel-head">
              <div>
                <h2 id="category-tree-title">Дерево категорий</h2>
                <p className="muted">
                  {tree
                    ? `Всего категорий: ${categoryCount}. Вложенность показана отступами.`
                    : treeError
                      ? 'Не удалось загрузить структуру категорий.'
                      : 'Загружаем структуру категорий…'}
                </p>
              </div>
              <button
                className="button button--secondary button--small"
                type="button"
                disabled={saving || loading || busyId !== null || tree === null}
                onClick={startCreateRoot}
              >
                Новая корневая
              </button>
            </div>

            <div className="taxonomy-feedback" aria-live="polite">
              {treeMessage ? <Alert tone="success">{treeMessage}</Alert> : null}
              {treeError && tree !== null ? <Alert tone="error">{treeError}</Alert> : null}
            </div>

            {loading && tree !== null && tree.length > 0 ? (
              <LoadingState label="Обновляем дерево…" compact skeletonLines={0} />
            ) : null}

            <div className="taxonomy-tree-wrap" aria-busy={loading}>
              {tree === null ? (
                treeError ? (
                  <ErrorState
                    title="Не удалось загрузить категории"
                    message={treeError}
                    nextAction="Проверьте подключение и повторите попытку."
                    onRetry={retryLoad}
                    compact
                  />
                ) : (
                  <LoadingState label="Загружаем категории…" compact skeletonLines={0} />
                )
              ) : tree.length === 0 ? (
                loading ? (
                  <LoadingState label="Загружаем категории…" compact skeletonLines={0} />
                ) : (
                  <EmptyState
                    title="Категорий пока нет"
                    description="Создайте первую категорию в форме — она появится в дереве."
                    compact
                  />
                )
              ) : (
                <CategoryTree
                  nodes={tree}
                  busyId={busyId}
                  disabled={saving || loading}
                  onEdit={startEdit}
                  onMove={startMove}
                  onCreateChild={startCreateChild}
                  onDelete={(node) => void handleDelete(node)}
                />
              )}
            </div>
          </section>

          <aside
            className="taxonomy-form-panel"
            ref={formPanelRef}
            aria-labelledby="category-form-title"
          >
            <h2 id="category-form-title">{formTitle}</h2>
            <p className="muted taxonomy-form-description">
              {isEditing
                ? 'Измените поля и сохраните. Смена родителя перемещает категорию вместе с вложенными.'
                : 'Заполните поля и сохраните. После создания ветка появится в дереве.'}
            </p>

            <div className="taxonomy-feedback" aria-live="polite">
              {formMessage ? <Alert tone="success">{formMessage}</Alert> : null}
              {formError ? <Alert tone="error">{formError}</Alert> : null}
            </div>

            <form
              className="taxonomy-form"
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
            >
              <label className="settings-field">
                <span>Название</span>
                <input
                  ref={nameInputRef}
                  type="text"
                  name="name"
                  required
                  maxLength={120}
                  value={form.name}
                  disabled={saving}
                  placeholder="Например, Backend"
                  onChange={(event) => updateField('name', event.target.value)}
                />
                <span className="settings-hint">Обязательное поле, до 120 символов.</span>
              </label>

              <label className="settings-field">
                <span>Slug</span>
                <input
                  type="text"
                  name="slug"
                  maxLength={120}
                  value={form.slug}
                  disabled={saving}
                  placeholder="backend"
                  onChange={(event) => updateField('slug', event.target.value)}
                />
                <span className="settings-hint">
                  {isEditing
                    ? 'Если оставить поле пустым, slug не изменится.'
                    : 'Если оставить поле пустым, slug сформируется из названия.'}{' '}
                  Латиница, цифры и дефисы.
                </span>
              </label>

              <label className="settings-field">
                <span>Описание</span>
                <textarea
                  name="description"
                  rows={3}
                  maxLength={2000}
                  value={form.description}
                  disabled={saving}
                  placeholder="Необязательное описание категории"
                  onChange={(event) => updateField('description', event.target.value)}
                />
                <span className="settings-hint">Необязательно, до 2000 символов.</span>
              </label>

              <label className="settings-field">
                <span>Родительская категория</span>
                <select
                  ref={parentSelectRef}
                  name="parentId"
                  value={form.parentId}
                  disabled={saving || loading || tree === null}
                  onChange={(event) => updateField('parentId', event.target.value)}
                >
                  <option value="">Корневая категория</option>
                  {parentOptions.map(({ node: option, depth }) => (
                    <option key={option.id} value={option.id}>
                      {'— '.repeat(depth)}
                      {option.name}
                    </option>
                  ))}
                </select>
                <span className="settings-hint">
                  {isEditing
                    ? 'Смена родителя перемещает категорию вместе с потомками. Сама категория и её потомки недоступны для выбора.'
                    : 'Оставьте «Корневая», чтобы создать категорию верхнего уровня, или выберите родителя.'}
                </span>
              </label>

              <label className="settings-field">
                <span>Порядок сортировки</span>
                <input
                  type="number"
                  name="sortOrder"
                  min={0}
                  max={MAX_SORT_ORDER}
                  step={1}
                  required
                  value={form.sortOrder}
                  disabled={saving}
                  onChange={(event) => updateField('sortOrder', event.target.value)}
                />
                <span className="settings-hint">
                  Целое число от 0 до 1 000 000. Чем меньше значение, тем выше категория в списке.
                </span>
              </label>

              <div className="taxonomy-form-actions">
                <button
                  className="button"
                  type="submit"
                  disabled={saving || loading || tree === null}
                >
                  {saving
                    ? isEditing
                      ? 'Сохраняем…'
                      : 'Создаём…'
                    : isEditing
                      ? 'Сохранить изменения'
                      : 'Создать категорию'}
                </button>
                <button
                  className="button button--secondary"
                  type="button"
                  disabled={saving}
                  onClick={isEditing ? cancelEdit : clearCreateForm}
                >
                  {isEditing ? 'Отмена' : 'Очистить поля'}
                </button>
              </div>
            </form>
          </aside>
        </div>
      </div>
    </section>
  );
}
