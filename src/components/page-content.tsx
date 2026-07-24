import { AppSidebar, type AppSidebarItem } from "@/components/app-sidebar"
import { Chatbot } from "@/components/chatbot"
import { Footer } from "@/components/footer"
import { Navbar } from "@/components/navbar"
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"

function PageContent({
  children,
  showNavbar = true,
  showSidebar = false,
  showFooter = true,
  showChatbot = true,
  navbarTitle,
  navbarActions,
  onNavbarTitleClick,
  sidebarItems,
  footer,
  className,
}: {
  children: React.ReactNode
  showNavbar?: boolean
  showSidebar?: boolean
  showFooter?: boolean
  showChatbot?: boolean
  navbarTitle?: string
  navbarActions?: React.ReactNode
  onNavbarTitleClick?: () => void
  sidebarItems?: AppSidebarItem[]
  footer?: React.ReactNode
  className?: string
}) {
  const content = (
    <div className={cn("flex min-h-full flex-1 flex-col", className)}>
      {showNavbar && (
        <Navbar
          title={navbarTitle}
          actions={navbarActions}
          onTitleClick={onNavbarTitleClick}
          showSidebarTrigger={showSidebar}
        />
      )}
      <main className="flex flex-1 flex-col">{children}</main>
      {showFooter && <Footer>{footer}</Footer>}
    </div>
  )

  return (
    <>
      {showSidebar ? (
        <SidebarProvider>
          <AppSidebar items={sidebarItems} />
          <SidebarInset>{content}</SidebarInset>
        </SidebarProvider>
      ) : (
        content
      )}
      {showChatbot && <Chatbot />}
    </>
  )
}

export { PageContent }
