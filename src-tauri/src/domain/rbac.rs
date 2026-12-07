use serde::{Deserialize, Serialize};

/// Rôle global d'un compte utilisateur.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GlobalRole {
    /// Administrateur global : crée/désactive les comptes, gère les espaces et paramètres.
    Admin,
    /// Utilisateur standard soumis aux droits granulaires par Espace/Projet.
    Member,
}

/// Rôle granulaire attribué sur un Espace ou surchargé sur un Projet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ScopeRole {
    /// Lecture seule stricte.
    Reader = 1,
    /// Lecture + création/modification de tâches, temps, commentaires et chat.
    Contributor = 2,
    /// Gestion complète de l'espace/projet, templates, statuts, champs et membres.
    Admin = 3,
}

/// Actions métier soumises à contrôle RBAC côté backend Rust.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Permission {
    ReadContent,
    WriteTask,
    PostCommentOrChat,
    ManageProjectStructure,
    ManageMembers,
    ManageUsersGlobally,
}

/// Vérifie si un utilisateur possède la permission demandée dans un périmètre donné.
pub fn has_permission(
    global_role: GlobalRole,
    effective_scope_role: Option<ScopeRole>,
    permission: Permission,
) -> bool {
    if global_role == GlobalRole::Admin {
        return true;
    }

    match permission {
        Permission::ManageUsersGlobally => false,
        Permission::ReadContent => effective_scope_role.is_some(),
        Permission::WriteTask | Permission::PostCommentOrChat => {
            matches!(
                effective_scope_role,
                Some(ScopeRole::Contributor | ScopeRole::Admin)
            )
        }
        Permission::ManageProjectStructure | Permission::ManageMembers => {
            matches!(effective_scope_role, Some(ScopeRole::Admin))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_admin_has_all_permissions() {
        assert!(has_permission(
            GlobalRole::Admin,
            None,
            Permission::ManageUsersGlobally
        ));
        assert!(has_permission(
            GlobalRole::Admin,
            None,
            Permission::ManageProjectStructure
        ));
    }

    #[test]
    fn reader_can_only_read() {
        assert!(has_permission(
            GlobalRole::Member,
            Some(ScopeRole::Reader),
            Permission::ReadContent
        ));
        assert!(!has_permission(
            GlobalRole::Member,
            Some(ScopeRole::Reader),
            Permission::WriteTask
        ));
        assert!(!has_permission(
            GlobalRole::Member,
            Some(ScopeRole::Reader),
            Permission::ManageMembers
        ));
    }

    #[test]
    fn contributor_can_write_tasks_but_not_manage_structure() {
        assert!(has_permission(
            GlobalRole::Member,
            Some(ScopeRole::Contributor),
            Permission::WriteTask
        ));
        assert!(has_permission(
            GlobalRole::Member,
            Some(ScopeRole::Contributor),
            Permission::PostCommentOrChat
        ));
        assert!(!has_permission(
            GlobalRole::Member,
            Some(ScopeRole::Contributor),
            Permission::ManageProjectStructure
        ));
    }

    #[test]
    fn member_without_scope_role_cannot_see_content() {
        assert!(!has_permission(
            GlobalRole::Member,
            None,
            Permission::ReadContent
        ));
    }
}
