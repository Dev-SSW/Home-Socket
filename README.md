# Home-Socket

> Hi-Coding 팀 프로젝트에서 경험한 쇼핑몰 백엔드의 성능·운영 과제를 바탕으로, 데이터 정합성, 조회 성능, 이벤트 처리 및 배포 구조를 개선한 개인 프로젝트입니다.

**Java / Spring Boot 기반 이커머스 백엔드** · 개인 프로젝트 · 성능 측정 및 운영 환경 개선

## 프로젝트 소개

Hi-Coding에서 쇼핑몰 기능을 구현하고 서버를 운영하며 조회 쿼리와 배포·장애 대응의 중요성을 경험했습니다. Home-Socket에서는 기존 커머스 도메인을 다시 구성하고, Redis 캐시와 데이터베이스 인덱스를 비교할 수 있는 테스트 환경, 동시 주문을 고려한 정합성 제어, 결제 완료 알림 및 독립적인 배포 인프라를 구현했습니다.

회원·상품·카테고리·장바구니·주문·쿠폰·배송·리뷰를 다루며, 결제는 실제 PG 연동이 아닌 **Mock 결제**로 처리합니다. 웹 화면도 제공하지만 프로젝트의 주요 개발 범위는 백엔드와 인프라입니다.

## 주요 기능

| 구분 | 구현 기능 |
| --- | --- |
| 회원·인증 | JWT 로그인 및 토큰 재발급, Google/Naver OAuth2, 사용자·관리자 권한 |
| 상품·주문 | 계층형 카테고리, 상품 CRUD/조회, 장바구니, 주문 생성·취소 |
| 결제·배송 | Mock 결제 승인, 쿠폰 적용, 재고 차감, 배송 상태 관리 |
| 조회·알림 | Redis 캐시, Kafka 결제 완료 이벤트, WebSocket/STOMP 알림 |
| 상품 이미지 | OCI Object Storage에 이미지 저장, 교체·삭제 및 조회 API |

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| Backend | Java 21, Spring Boot 3.5.4, Spring Security, Spring Data JPA |
| Database | PostgreSQL, Flyway |
| Cache / Event | Redis, Kafka, WebSocket/STOMP |
| Infra / Storage | Oracle Cloud, OCI Object Storage, Docker Compose, Nginx |
| CI/CD / Test | GitHub Actions, JUnit 5, k6 |
| API Documentation | Swagger / OpenAPI |

## 시스템 아키텍처

![Home-Socket 시스템 아키텍처](docs/images/home-socket-architecture.svg)

OCI의 애플리케이션 서버와 PostgreSQL 서버를 분리했습니다. 외부 요청은 Nginx를 통해 Spring Boot로 전달하며, Redis와 Kafka는 앱 서버에서 Docker Compose로 함께 운영합니다. 상품 이미지는 Object Storage에 저장하고 DB에는 객체 키를 보관합니다.

[배포 및 운영 구성](docs/deployment.md)

## 주요 구현과 설계

**동시 주문 정합성.** 동시 주문 시 재고 초과 차감이나 쿠폰 중복 사용을 방지하기 위해 장바구니 항목·상품 재고·발급 쿠폰 조회에 비관적 락을 적용했습니다. 장바구니 상품과 쿠폰 발급의 중복 생성은 DB Unique 제약으로 방지합니다.

**조회 성능과 캐시.** 상품·카테고리·리뷰의 반복 조회에는 Redis 캐시를 적용하고, 변경 API에서 관련 캐시를 무효화했습니다. DTO Projection, 페이징, EntityGraph/Fetch Join 등을 적용하고 인덱스와 캐시 적용 여부를 k6로 비교했습니다.

**결제 완료 이벤트.** Mock 결제 승인 후 DB 트랜잭션이 커밋되면 Kafka의 `order.paid` 이벤트를 발행합니다. Consumer에서 사용자·관리자 알림을 저장하고 WebSocket으로 전송하며, `dedup_key` Unique 제약으로 같은 이벤트의 알림 중복 저장을 방지합니다.

**상품 이미지 관리.** OCI Object Storage에 파일을 업로드하고 상품의 `image_key`를 갱신합니다. 이미지 교체 시 DB 커밋 후 이전 객체를 삭제하도록 구현했습니다.

## 성능 검증

프로젝트의 [성능 테스트 문서](docs/performance.md)에 기록된 주요 Read/Write 시나리오의 p95 비교 결과입니다.

| 측정 범위 | 변경 전 p95 | 변경 후 p95 | 변화 |
| --- | ---: | ---: | ---: |
| Read 전체 | 21.49ms | 19.33ms | 약 10.0% 감소 |
| Write 전체 | 125.19ms | 73.77ms | 약 41.1% 감소 |

위 수치는 테스트 시나리오 집계 결과입니다. 개별 API에서는 개선과 회귀가 함께 나타났으며, 모든 요청에서 같은 비율의 성능 향상을 의미하지 않습니다.

## 데이터 모델

Flyway V1~V6으로 주요 스키마와 인덱스를 관리합니다. 주문·결제·재고·회원·쿠폰·알림 관계와 이미지 저장을 위한 `image_key`를 포함합니다.

<details>
<summary><b>주요 ERD 펼쳐 보기</b></summary>

![Home-Socket ERD](docs/images/home-socket-erd.svg)

</details>

## CI/CD 및 운영

Pull Request에서는 Java 21 기반 Gradle 빌드만 수행하고, `main`에 Push되면 JAR를 OCI App 서버로 전송합니다. 서버에서 이전 JAR를 백업하고 앱 컨테이너를 재생성한 뒤 `/v3/api-docs`의 HTTP 응답을 확인합니다. 확인에 실패하면 백업된 JAR로 복구를 시도합니다.

<details>
<summary><b>CI/CD 파이프라인 펼쳐 보기</b></summary>

![Home-Socket CI/CD](docs/images/home-socket-ci-cd.svg)

</details>

배포 트리거, 빌드 설정과 복구 절차는 [CI/CD 상세 문서](docs/ci-cd.md)에 정리했습니다.

## 문제 해결 경험

| 사례 | 대응 및 현재 상태 |
| --- | --- |
| JWT 인증 중 중복 DB 조회 | 이미 조회한 사용자 정보를 재사용해 요청당 조회를 최대 3회에서 2회로 축소 |
| Redis 직렬화 문제 | 페이지·리스트 조회 결과를 전용 응답 DTO로 감싸 캐싱 |
| 인덱스 비교 환경 구성 | 동일 조건의 성능 비교를 위해 PostgreSQL과 Flyway 기반으로 전환 |

추가적인 장애 대응과 검증 과정은 [트러블슈팅](docs/troubleshooting.md) 및 [CI/CD 상세 문서](docs/ci-cd.md)에서 확인할 수 있습니다.

## Hi-Coding에서 확장한 설계

Hi-Coding 팀 프로젝트의 쇼핑몰 개발과 AWS 운영 경험을 출발점으로 삼았습니다. Home-Socket에서는 **성능 비교 환경, 데이터 정합성 제어, Kafka 알림 처리, OCI 인프라**를 별도의 개인 프로젝트로 구축했습니다.

[Hi-Coding과 Home-Socket의 구현 비교](docs/hi-coding-to-home-socket.md)

## 상세 문서

- [주요 API](docs/api.md)
- [성능 측정 및 쿼리 최적화](docs/performance.md)
- [트러블슈팅](docs/troubleshooting.md)
- [배포 인프라 및 운영](docs/deployment.md)
- [CI/CD 파이프라인](docs/ci-cd.md)
- [Hi-Coding에서 Home-Socket으로](docs/hi-coding-to-home-socket.md)
