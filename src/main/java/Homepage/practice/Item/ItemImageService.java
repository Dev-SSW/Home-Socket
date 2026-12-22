package Homepage.practice.Item;

import Homepage.practice.Exception.ImageFailure;
import Homepage.practice.Item.DTO.ItemImageDownloadResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

@Slf4j
@Service
@RequiredArgsConstructor
public class ItemImageService {
    private final ItemRepository itemRepository;
    private final OciImageStorageService ociImageStorageService;
    // DB 커밋 성공 후 외부 파일을 정리하기 위해 사용
    private final TransactionTemplate transactionTemplate;

    public ItemImageDownloadResponse download(Long itemId) {
        Item item = itemRepository.findById(itemId).orElseThrow(() -> new ImageFailure(HttpStatus.NOT_FOUND, "상품이 없습니다."));

        if (item.getImageKey() == null) {
            throw new ImageFailure(HttpStatus.NOT_FOUND, "등록된 이미지가 없습니다.");
        }
        return ociImageStorageService.download(item.getImageKey());
    }

    public ItemImageDownloadResponse download(String imageKey) {
        // 이미지 키를 직접 받아오기
        if (imageKey == null || !imageKey.matches("products/"
                        + "[0-9a-f]{8}-[0-9a-f]{4}-"
                        + "[0-9a-f]{4}-[0-9a-f]{4}-"
                        + "[0-9a-f]{12}\\.(jpg|png|webp)")) {
            throw new ImageFailure(
                    HttpStatus.BAD_REQUEST,
                    "잘못된 이미지 키입니다.");
        }
        return ociImageStorageService.download(imageKey);
    }

    /** 새 파일 업로드 → DB 키 변경 → 이전 파일 삭제 */
    @CacheEvict(cacheNames = {"getItem", "getAllItem", "getItemsByCategory"}, allEntries = true)
    public void upload(Long itemId, MultipartFile file) {
        if (!itemRepository.existsById(itemId)) {
            throw new ImageFailure(HttpStatus.NOT_FOUND, "상품이 없습니다.");
        }

        String newImageKey = ociImageStorageService.upload(file);
        String previousImageKey;
        try {
            // 트랜잭션 안에서 상품을 조회하고, DB의 이미지 키를 새 키로 변경
            // OCI 파일 삭제는 DB 롤백으로 복구되지 않으므로, 이전 파일은 DB 커밋 성공 후 삭제한다.
            previousImageKey = transactionTemplate.execute(status -> {
                Item item = itemRepository.findImageItemForUpdate(itemId)
                        .orElseThrow(() -> new ImageFailure(HttpStatus.NOT_FOUND, "상품이 없습니다."));
                String previousKey = item.getImageKey();
                item.changeImageKey(newImageKey);
                itemRepository.flush();
                // 삭제할 이전 이미지 키를 트랜잭션 밖으로 전달
                return previousKey;
            });
        } catch (RuntimeException ex) {
            // DB 저장에 실패하면 새 파일을 정리하고, DB의 기존 이미지 연결은 유지한다.
            deleteUnusedImage(newImageKey);
            throw ex;
        }
        // DB 커밋 성공 시 이전 이미지 파일 삭제
        deleteUnusedImage(previousImageKey);
    }

    /** 상품은 유지하고 DB 이미지 연결을 해제한 뒤 파일을 삭제한다. */
    @CacheEvict(cacheNames = {"getItem", "getAllItem", "getItemsByCategory"}, allEntries = true)
    public void delete(Long itemId) {
        String previousImageKey = transactionTemplate.execute(status -> {
            Item item = itemRepository.findImageItemForUpdate(itemId)
                    .orElseThrow(() -> new ImageFailure(HttpStatus.NOT_FOUND, "상품이 없습니다."));
            String previousKey = item.getImageKey();
            item.changeImageKey(null);
            return previousKey;
        });
        deleteUnusedImage(previousImageKey);
    }

    /** 사용하지 않는 이미지 제거
     * 삭제 실패 시 로그의 객체 키로 수동 정리 */
    public void deleteUnusedImage(String imageKey) {
        if (imageKey == null) {
            return;
        }
        try {
            if (!itemRepository.existsByImageKey(imageKey)) {
                ociImageStorageService.delete(imageKey);
            }
        } catch (RuntimeException ex) {
            log.warn("OCI 이미지 수동 정리가 필요합니다. objectKey={}", imageKey);
        }
    }
}
